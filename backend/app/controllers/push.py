import time
import os
import secrets
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.monitoring import notification_failure
from app.services import push
from app.store import current_user, database, decode, digest, encode

router = APIRouter(prefix="/api/v1/push")


@router.get("/key")
def public_key(owner: int = Depends(current_user)):
    push.config()
    return {"key": os.environ["VAPID_PUBLIC_KEY"]}


@router.put("/device")
def subscribe(device: push.Device, owner: int = Depends(current_user)):
    push.config()
    key = digest(device.endpoint)
    with database() as db:
        previous = db.execute("SELECT owner FROM push_devices WHERE endpoint_hash=?", (key,)).fetchone()
        saved = db.execute("""INSERT INTO push_devices(endpoint_hash,owner,subscription) VALUES(?,?,?)
            ON CONFLICT(endpoint_hash) DO UPDATE SET subscription=excluded.subscription
            WHERE push_devices.owner=excluded.owner RETURNING owner""",
            (key, owner, encode(device.model_dump()))).fetchone()
        if not saved:
            raise HTTPException(409, "This browser is linked to another account. Turn off reminders there first.")
    try:
        push.schedule(push.times(owner))
    except httpx.HTTPError:
        notification_failure("subscription_schedule")
        if not previous:
            with database() as db:
                db.execute("DELETE FROM push_devices WHERE endpoint_hash=? AND owner=?", (key, owner))
        raise HTTPException(503, "Couldn’t schedule alerts. Please retry.")
    return {"ok": True}


@router.delete("/device")
def unsubscribe(device: push.Device, owner: int = Depends(current_user)):
    with database() as db:
        db.execute("DELETE FROM push_devices WHERE endpoint_hash=? AND owner=?", (digest(device.endpoint), owner))
    return {"ok": True}


def internal(authorization: str = Header("")):
    push.config()
    if not secrets.compare_digest(authorization.encode(), ("Bearer " + os.environ["CRON_SECRET"]).encode()):
        raise HTTPException(403, "Forbidden")


@router.get("/schedule", dependencies=[Depends(internal)])
def scheduled_times():
    return {"slots": push.times()}


class Job(BaseModel):
    instant: int = Field(gt=0, lt=4102444800)


@router.post("/dispatch", dependencies=[Depends(internal)])
def dispatch(job: Job):
    return push.dispatch(job.instant)


@router.post("/status")
def device_status(device: push.Device, owner: int = Depends(current_user)):
    with database() as db:
        row = db.execute("SELECT owner FROM push_devices WHERE endpoint_hash=? AND owner=?",
                         (digest(device.endpoint), owner)).fetchone()
    return {"enabled": bool(row)}


class Check(BaseModel):
    ticket: str = Field(pattern=r"^[a-f0-9]{32}$")


@router.post("/test", status_code=202)
def request_check(device: push.Device, owner: int = Depends(current_user)):
    origin = push.config()
    key = digest(device.endpoint)
    ticket = secrets.token_hex(16)
    now = int(time.time())
    with database() as db:
        issued = db.execute("""INSERT INTO push_checks(endpoint_hash,ticket,due,claimed)
            SELECT endpoint_hash,?,?,0 FROM push_devices WHERE endpoint_hash=? AND owner=?
            ON CONFLICT(endpoint_hash) DO UPDATE SET ticket=excluded.ticket,due=excluded.due,claimed=0
            WHERE push_checks.due<=? RETURNING ticket""", (ticket, now + 30, key, owner, now - 30)).fetchone()
    if not issued:
        raise HTTPException(409, "Check that reminders are on for this device and wait a minute between tests.")
    try:
        response = httpx.post(origin + "/api/reminder-schedule", json={"ticket": ticket},
                              headers={"Authorization": "Bearer " + os.environ["CRON_SECRET"]}, timeout=12)
        response.raise_for_status()
    except httpx.HTTPError:
        notification_failure("test_schedule")
        raise HTTPException(503, "Couldn’t confirm scheduling. Wait a minute before retrying.")
    return {"scheduled": True}


@router.post("/test-delivery", dependencies=[Depends(internal)])
def deliver_check(check: Check):
    now = int(time.time())
    with database() as db:
        claim = db.execute("""UPDATE push_checks SET claimed=1 WHERE ticket=? AND claimed=0
            AND due BETWEEN ? AND ? RETURNING endpoint_hash""", (check.ticket, now - 90, now + 2)).fetchone()
        if not claim:
            return {"sent": False}
        row = db.execute("SELECT subscription FROM push_devices WHERE endpoint_hash=?",
                         (claim["endpoint_hash"],)).fetchone()
    if not row:
        return {"sent": False}
    status = push.deliver(decode(row["subscription"]), test=True)
    if not 200 <= status < 300:
        notification_failure("test_push_provider", status)
        raise HTTPException(502, "Test push was rejected.")
    return {"sent": True}
