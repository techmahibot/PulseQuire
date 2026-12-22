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
    "analyte": "name",
    "test description": "name",
    "observed value": "value",
    "test result": "value",
    "biological reference interval": "reference",
    "biological reference range": "reference",
    "normal range": "reference",
    "ref. range": "reference",
    "flag": "flag",
    "method": "method",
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
        columns = None
        separator = None
        for line in page.text.splitlines():
            if not line.strip():
                continue
            sep = "|" if "|" in line else ";" if ";" in line else None
            parts = ([v.strip() for v in line.strip().split(sep)] if sep
                     else re.split(r"[ \t]{2,}|\t", line.strip()))
            labels = [_COLUMN_LABELS.get(part.casefold().rstrip(":")) for part in parts]
            if "name" in labels and "value" in labels:
                columns = None
                if None not in labels and len(set(labels)) == len(labels) and {"name", "value", "unit"} <= set(labels):
                    columns, separator = labels, sep
                elif sep == "|":
                    separator = "unsupported"
                continue
            if sep == "|" and not parse_pipes:
                continue
            if columns and separator == sep:
                if len(parts) == len(columns) - 1 and columns[-1] == "reference":
                    parts.append("")
                if len(parts) != len(columns):
                    continue
                row = dict(zip(columns, parts))
                row.setdefault("reference", "")
            elif sep == "|" and len(parts) == 4 and separator != "unsupported":
                row = dict(zip(_COLUMNS, parts))
            else:
                continue
            # Strip a separate lab flag only. Never guess digits or drop inequality signs.
            value = re.sub(r"\s+(?:H|L|High|Low|↑|↓)$", "", row["value"], flags=re.I)
            if not re.search(r"[A-Za-z]", row["name"]) or not _NUMBER.fullmatch(value) or not row["unit"]:
                continue
            if page.source == "ocr" and row["name"].casefold() in {"wbc", "rbc", "hdl", "ldl", "tsh", "alt", "ast"}:
                row["name"] = row["name"].upper()
            row["value"] = value
            rows.append({**{k: row[k] for k in _COLUMNS}, "page": page.page})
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
