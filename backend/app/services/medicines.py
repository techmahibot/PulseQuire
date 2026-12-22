"""One encrypted daily snapshot per medicine. Legacy logs represent completed days."""
from typing import Annotated

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.store import decode, encode, hosted

Clock = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]


class Inventory(BaseModel):
    stock: int = Field(ge=0, le=1000000, strict=True)
    units: int = Field(ge=1, le=1000, strict=True)
    threshold: int = Field(ge=0, le=1000000, strict=True)
    refill_time: Clock


class Medicine(BaseModel):
    inventory: Inventory | None = None
    expected_stock: int | None = Field(default=None, exclude=True)
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    time: Clock
    note: str = Field(max_length=100)
    times: list[Clock] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def check_schedule(self):
        self.times = sorted(self.times or [self.time])
        if len(set(self.times)) != len(self.times) or self.time != self.times[0]:
            raise ValueError("Use distinct times and put the earliest time first.")
        return self


def slots(med):
    return med.get("times") or [med["time"]]


def locked_medicine(db, owner, record_id):
    if not hosted:
        db.execute("BEGIN IMMEDIATE")
    query = "SELECT payload FROM records WHERE owner=? AND id=? AND kind='medicines'"
    row = db.execute(query + (" FOR UPDATE" if hosted else ""), (owner, record_id)).fetchone()
    if not row:
        raise HTTPException(404, "Medicine unavailable.")
    return decode(row["payload"])


def update(db, record_id, med):
    db.execute("UPDATE records SET payload=? WHERE id=?", (encode(med), record_id))


def daily(db, record_id, day, med):
    row = db.execute("SELECT payload FROM dose_checks WHERE medicine=? AND day=?", (record_id, day)).fetchone()
    if row:
        return decode(row["payload"])["taken"]
    if db.execute("SELECT day FROM logs WHERE medicine=? AND day=?", (record_id, day)).fetchone():
        return {med["time"]: 0}
    return {}


def save_day(db, record_id, day, med, taken):
    times = slots(med)
    db.execute("""INSERT INTO dose_checks(medicine,day,payload) VALUES(?,?,?)
        ON CONFLICT(medicine,day) DO UPDATE SET payload=excluded.payload""",
        (record_id, day, encode(dict(times=times, taken=taken))))
    if set(times) == set(taken):
        db.execute("INSERT INTO logs VALUES(?,?) ON CONFLICT(medicine,day) DO NOTHING", (record_id, day))
    else:
        db.execute("DELETE FROM logs WHERE medicine=? AND day=?", (record_id, day))


def history(db, med, today):
    med["times"] = slots(med)
    checks = {}
    for row in db.execute("SELECT day,payload FROM dose_checks WHERE medicine=?", (med["id"],)):
        data = decode(row["payload"])
        checks[row["day"]] = {"times": data["times"], "logged": sorted(data["taken"])}
    med["checks"] = checks
    med["logged"] = checks[today]["logged"] if today in checks else (
        [med["time"]] if today in med["days"] else [])

def adjust(med, taken, minute, logging):
    inventory = med.get("inventory")
    if logging:
        # Zero stock must never prevent a truthful check-in. Undo restores only
        # the actual inventory deduction, even after a quantity change.
        used = min(inventory["stock"], inventory["units"]) if inventory else 0
        taken[minute] = used
        if inventory:
            inventory["stock"] -= used
    else:
        used = taken.pop(minute)
        if inventory:
            inventory["stock"] += used


def reminders(med):
    times = set(slots(med))
    if inventory := med.get("inventory"):
        times.add(inventory["refill_time"])
    return sorted(times)
