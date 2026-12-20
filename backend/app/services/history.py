import re
from datetime import date, timedelta
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.services.ranges import range_status


class Reading(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    value: str = Field(pattern=r"^-?[0-9]{1,12}(\.[0-9]{1,8})?$")
    unit: str = Field(min_length=1, max_length=50)
    reference: str = Field(max_length=100)
    page: int = Field(ge=1)


_COLUMN_LABELS = {
    "test": "name",
    "test name": "name",
    "investigation": "name",
    "parameter": "name",
    "result": "value",
    "value": "value",
    "unit": "unit",
    "units": "unit",
    "reference range": "reference",
    "reference interval": "reference",
    "printed range": "reference",
}
_COLUMNS = ("name", "value", "unit", "reference")
_NUMBER = re.compile(r"-?[0-9]{1,12}(?:\.[0-9]{1,8})?")


def extract_rows(pages, *, parse_pipes=True):
    rows = []
    for page in pages:
        table_columns = None
        for line in page.text.splitlines():
            if not line.strip():
                continue
            if "|" in line:
                parts = [part.strip() for part in line.split("|")]
                if parse_pipes and len(parts) == 4 and parts[0].lower() != "test name":
                    value = parts[1]
                    numeric = _NUMBER.fullmatch(value) if page.source == "ocr" else re.search(r"\d", value)
                    if numeric:
                        rows.append(dict(zip(_COLUMNS, parts), page=page.page))
                table_columns = None
                continue

            parts = re.split(r"[ \t]{2,}|\t", line.strip())
            labels = [_COLUMN_LABELS.get(part.casefold()) for part in parts]
            if len(labels) == 4 and set(labels) == set(_COLUMNS):
                table_columns = labels
                continue
            if table_columns is None:
                continue
            if len(parts) == 3 and table_columns[-1] == "reference":
                parts.append("")
            if len(parts) != 4:
                table_columns = None
                continue
            row = dict(zip(table_columns, parts))
            if not re.search(r"[A-Za-z]", row["name"]) or not _NUMBER.fullmatch(row["value"]) or not row["unit"]:
                table_columns = None
                continue
            rows.append(dict(row, page=page.page))
    return rows


def comparison(previous, current):
    changes = []
    for row in current["rows"]:
        matches = [old for old in previous["rows"] if old["name"].casefold() == row["name"].casefold()]
        if len(matches) != 1 or matches[0]["unit"] != row["unit"]:
            continue
        old = matches[0]
        baseline = Decimal(old["value"])
        delta = Decimal(row["value"]) - baseline
        changes.append(dict(name=row["name"], unit=row["unit"], previous=old["value"],
                            current=row["value"], change=f"{delta:+f}" if delta else "0",
                            percent=f"{delta * 100 / baseline:+.1f}%" if baseline > 0 else None,
                            ranges=[old["reference"], row["reference"]],
                            statuses=[range_status(item["value"], item["unit"], item["reference"])
                                      for item in (old, row)]))
    return changes


def streak(days: set[str], today: date) -> int:
    cursor = today if today.isoformat() in days else today - timedelta(days=1)
    count = 0
    while cursor.isoformat() in days:
        count += 1
        cursor -= timedelta(days=1)
    return count


def best_streak(ordered_days: list[str]) -> int:
    """Longest consecutive run in ascending, unique ISO calendar dates."""
    best = run = 0
    previous = None
    for value in ordered_days:
        day = date.fromisoformat(value)
        run = run + 1 if previous and day - previous == timedelta(days=1) else 1
        previous = day
        best = max(best, run)
    return best
