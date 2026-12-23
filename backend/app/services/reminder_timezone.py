"""Resolve daily wall-clock schedules using the account's IANA time zone."""
from datetime import date, datetime, time, timedelta, timezone
import re
from typing import Annotated
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AfterValidator

from app.store import decode

DEFAULT_ZONE = "Asia/Kolkata"


def validate_zone(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9_+/-]{1,80}", value) or value.startswith(("posix/", "right/")):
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


def calendar_entries(times: list[str], skipped: list[str], now: float, zone: ZoneInfo):
    """Expand one year into UTC dates to make calendar imports portable."""
    def utc(instant: float) -> str:
        return datetime.fromtimestamp(instant, timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    day = datetime.fromtimestamp(now, zone).date()
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PulseQuire//Daily reminder//EN"]
    for minute in times:
        dates = []
        for offset in range(366):
            if offset == 0 and minute in skipped:
                continue
            instant = wall_instant(day + timedelta(days=offset), minute, zone)
            if instant is not None and instant > now:
                dates.append(utc(instant))
        if not dates:
            continue
        lines.extend(["BEGIN:VEVENT", f"UID:{uuid4()}@pulsequire", f"DTSTAMP:{utc(now)}",
                      f"DTSTART:{dates[0]}", "DURATION:PT5M", "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
                      "SUMMARY:PulseQuire check-in"])
        lines.extend("RDATE:" + value for value in dates[1:])
        lines.extend(["BEGIN:VALARM", "TRIGGER:PT0S", "ACTION:DISPLAY",
                      "DESCRIPTION:Review your PulseQuire schedule", "END:VALARM", "END:VEVENT"])
    return "\r\n".join([*lines, "END:VCALENDAR", ""])
