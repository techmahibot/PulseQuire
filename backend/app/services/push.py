"""One private reminder per subscribed device and scheduled India-time minute."""
import base64
import os
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
import requests
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicKey, SECP256R1
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator
from pywebpush import WebPushException, webpush

from app.store import database, decode
from app.services.medicines import reminders, slots

IST = ZoneInfo("Asia/Kolkata")


class Keys(BaseModel):
    p256dh: str = Field(pattern=r"^[A-Za-z0-9_-]{87}$")
    auth: str = Field(pattern=r"^[A-Za-z0-9_-]{22}$")

    @field_validator("p256dh")
    @classmethod
    def validate_key(cls, value):
        EllipticCurvePublicKey.from_encoded_point(SECP256R1(), base64.urlsafe_b64decode(value + "="))
        return value


class Device(BaseModel):
    endpoint: str = Field(max_length=2048, pattern=(
        r"^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|"
        r"web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[a-zA-Z0-9_:/=.%~-]+$"
    ))
    keys: Keys


class PushSession(requests.Session):
    def post(self, url, **kwargs):
        return super().post(url, allow_redirects=False, **kwargs)


def config():
    if not all(os.getenv(k) for k in ("VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY", "CRON_SECRET", "MEDIBRIDGE_WEB_ORIGIN")):
        raise HTTPException(503, "Background reminders are not configured.")
    return os.environ["MEDIBRIDGE_WEB_ORIGIN"].rstrip("/")


def times(owner=None):
    with database() as db:
        query = "SELECT payload FROM records WHERE kind='medicines' AND owner IN (SELECT owner FROM push_devices)"
        if owner is not None:
            query += " AND owner=?"
        rows = db.execute(query, (owner,) if owner is not None else ()).fetchall()
    return sorted({t for row in rows for t in reminders(decode(row["payload"]))})


def schedule(slots):
    if not slots:
        return
    response = httpx.post(config() + "/api/reminder-schedule", json={"slots": slots},
                          headers={"Authorization": "Bearer " + os.environ["CRON_SECRET"]}, timeout=12)
    response.raise_for_status()


def deliver(subscription, *, test=False, message="check-in"):
    try:
        with PushSession() as session:
            response = webpush(subscription_info=subscription, data="test" if test else message, ttl=60 if test else 300, timeout=6,
                               vapid_private_key=os.environ["VAPID_PRIVATE_KEY"],
                               vapid_claims={"sub": config()}, requests_session=session)
            return response.status_code
    except WebPushException as exc:
        return exc.response.status_code if exc.response is not None else 503
    except requests.RequestException:
        return 503


def dispatch(instant: int):
    now = datetime.now(IST)
    age = now.timestamp() - instant
    if age < -1 or age > 300:
        return {"active": False, "sent": 0}
    scheduled = datetime.fromtimestamp(instant, IST)
    day, minute = scheduled.date().isoformat(), scheduled.strftime("%H:%M")
    slot = day + "/" + minute
    active = set()
    due = set()
    refills = set()
    with database() as db:
        rows = db.execute("""SELECT r.owner,r.payload,l.day,c.payload AS checks FROM records r
            LEFT JOIN logs l ON l.medicine=r.id AND l.day=?
            LEFT JOIN dose_checks c ON c.medicine=r.id AND c.day=?
            WHERE r.kind='medicines' AND r.owner IN (SELECT owner FROM push_devices)""", (day, day)).fetchall()
        for row in rows:
            med = decode(row["payload"])
            owner = row["owner"]
            if minute in slots(med):
                active.add(owner)
                if not row["day"] and not (row["checks"] and minute in decode(row["checks"])["taken"]):
                    due.add(owner)
            inv = med.get("inventory")
            if inv and inv["refill_time"] == minute:
                active.add(owner)
                if inv["stock"] <= inv["threshold"]:
                    refills.add(owner)
        recipients = due | refills
        devices = db.execute("SELECT endpoint_hash,owner FROM push_devices").fetchall() if recipients else []
    sent = 0
    retry = False
    for device in devices:
        owner, key = device["owner"], device["endpoint_hash"]
        if owner not in recipients:
            continue
        with database() as db:
            claim = db.execute("""UPDATE push_devices SET last_slot=? WHERE endpoint_hash=? AND owner=?
                AND (last_slot IS NULL OR last_slot<?) RETURNING subscription""", (slot, key, owner, slot)).fetchone()
        if not claim:
            continue
        sub = decode(claim["subscription"])
        if owner in refills:
            status = deliver(sub, message="both" if owner in due else "refill")
        else:
            status = deliver(sub)
        if 200 <= status < 300:
            sent += 1
        elif status in (404, 410):
            with database() as db:
                db.execute("DELETE FROM push_devices WHERE endpoint_hash=? AND owner=? AND last_slot=?", (key, owner, slot))
        else:
            with database() as db:
                db.execute("UPDATE push_devices SET last_slot=NULL WHERE endpoint_hash=? AND owner=? AND last_slot=?",
                           (key, owner, slot))
            retry = True
    if retry:
        raise HTTPException(503, "Push provider unavailable.")
    return {"active": bool(active), "sent": sent}
