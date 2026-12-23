"""Resolve daily wall-clock schedules using the account's IANA time zone."""
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AfterValidator
from typing import Annotated

from app.store import decode

DEFAULT_ZONE = "Asia/Kolkata"


def validate_zone(value: str) -> str:
    if len(value) > 80 or value.startswith(("posix/", "right/")):
        raise ValueError("Choose a valid time zone.")
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError("Choose a valid time zone.") from exc
    return value


TimeZone = Annotated[str, AfterValidator(validate_zone)]


def profile_zone(profile: dict) -> ZoneInfo:
    return ZoneInfo(profile.get("reminder_timezone", DEFAULT_ZONE))


def owner_zone(db, owner: int) -> ZoneInfo:
    profile = db.execute("SELECT profile FROM users WHERE id=?", (owner,)).fetchone()
    return profile_zone(decode(profile["profile"])) if profile else ZoneInfo(DEFAULT_ZONE)


def wall_instant(day: date, minute: str, zone: ZoneInfo) -> int | None:
    wall = datetime.combine(day, time.fromisoformat(minute))
    # Use the first occurrence on days when clocks move back.
    instant = int(wall.replace(tzinfo=zone, fold=0).timestamp())
    if datetime.fromtimestamp(instant, zone).replace(tzinfo=None) != wall:
        return None  # This time does not exist on a spring-forward day.
    return instant


def next_instant(after: float, minute: str, zone: ZoneInfo) -> int:
    day = datetime.fromtimestamp(after, zone).date()
    while True:
        instant = wall_instant(day, minute, zone)
        if instant is not None and instant > after:
            return instant
        day += timedelta(days=1)
