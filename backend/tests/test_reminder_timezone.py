from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.services.reminder_timezone import next_instant, wall_instant


def test_recurrence_keeps_wall_time_over_daylight_saving():
    zone = ZoneInfo("America/New_York")
    before = wall_instant(date(2026, 3, 7), "08:00", zone)
    after = next_instant(before, "08:00", zone)
    assert after - before == 23 * 3600
    assert datetime.fromtimestamp(after, zone).hour == 8


def test_skips_missing_clock_time_and_chooses_first_repeated_time():
    zone = ZoneInfo("America/New_York")
    assert wall_instant(date(2026, 3, 8), "02:15", zone) is None
    before = wall_instant(date(2026, 3, 7), "02:15", zone)
    assert datetime.fromtimestamp(next_instant(before, "02:15", zone), zone).day == 9
    first = wall_instant(date(2026, 11, 1), "01:30", zone)
    assert datetime.fromtimestamp(first, zone).fold == 0
    assert datetime.fromtimestamp(next_instant(first, "01:30", zone), zone).day == 2
