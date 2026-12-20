import os
import secrets
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from app.services import push
from app.store import current_user, database, digest, encode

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
