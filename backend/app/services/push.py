"""One private reminder per subscribed device and scheduled instant."""
import base64
import os
from datetime import datetime, timezone
from time import time

import httpx
import requests
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicKey, SECP256R1
from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator
from pywebpush import WebPushException, webpush

from app.monitoring import notification_failure
from app.store import database, decode
from app.services.medicines import reminders, slots

from app.services.reminder_timezone import next_instant, profile_zone, wall_instant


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


def schedules(db, owner=None):
    query = """SELECT r.id,r.owner,r.payload,u.profile FROM records r
        JOIN users u ON u.id=r.owner
        WHERE r.kind='medicines' AND r.owner IN (SELECT owner FROM push_devices)"""
    return db.execute(query, ()) if owner is None else db.execute(query + " AND r.owner=?", (owner,))


def times(owner=None, *, after=None):
    after = time() if after is None else after
    with database() as db:
        wall_times = {(profile_zone(decode(row["profile"])), minute)
                      for row in schedules(db, owner) for minute in reminders(decode(row["payload"]))}
    return sorted({next_instant(after, minute, zone) for zone, minute in wall_times})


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
    age = time() - instant
    if age > 300:
        notification_failure("reminder_job_expired")
    if age < -1 or age > 300:
        return {"active": False, "sent": 0, "next": []}
    # Sort claims by the actual instant, even when an account moves to a new zone.
    slot = datetime.fromtimestamp(instant, timezone.utc).isoformat()
    upcoming = set()
    due = set()
    refills = set()
    with database() as db:
        for row in schedules(db):
            med = decode(row["payload"])
            owner = row["owner"]
            zone = profile_zone(decode(row["profile"]))
            local = datetime.fromtimestamp(instant, zone)
            day, minute = local.date(), local.strftime("%H:%M")
            if minute not in reminders(med) or wall_instant(day, minute, zone) != instant:
                continue
            upcoming.add(next_instant(instant, minute, zone))
            if minute in slots(med):
                completed = db.execute("SELECT day FROM logs WHERE medicine=? AND day=?",
                                       (row["id"], day.isoformat())).fetchone()
                checks = db.execute("SELECT payload FROM dose_checks WHERE medicine=? AND day=?",
                                    (row["id"], day.isoformat())).fetchone()
                if not completed and not (checks and minute in decode(checks["payload"])["taken"]):
                    due.add(owner)
            inv = med.get("inventory")
            if inv and inv["refill_time"] == minute and inv["stock"] <= inv["threshold"]:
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
            old_format = datetime.fromtimestamp(instant, profile_zone({})).strftime("%Y-%m-%d/%H:%M")
            claim = db.execute("""UPDATE push_devices SET last_slot=? WHERE endpoint_hash=? AND owner=?
                AND (last_slot IS NULL OR (substr(last_slot,11,1)<>'/' AND last_slot<?)
                    OR (substr(last_slot,11,1)='/' AND last_slot<?)) RETURNING subscription""",
                (slot, key, owner, slot, old_format)).fetchone()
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
            notification_failure("push_subscription_expired", status)
            with database() as db:
                db.execute("DELETE FROM push_devices WHERE endpoint_hash=? AND owner=? AND last_slot=?", (key, owner, slot))
        else:
            notification_failure("push_provider", status)
            with database() as db:
                db.execute("UPDATE push_devices SET last_slot=NULL WHERE endpoint_hash=? AND owner=? AND last_slot=?",
                           (key, owner, slot))
            retry = True
    if retry:
        raise HTTPException(503, "Push provider unavailable.")
    return {"active": bool(upcoming), "sent": sent, "next": sorted(upcoming)}
