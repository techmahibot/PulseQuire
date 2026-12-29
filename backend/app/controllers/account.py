import secrets
import time
from datetime import date, datetime

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
import httpx
from app.monitoring import notification_failure
from app.services import push, medicines as dosing
from app.services.medicines import Clock, Medicine
from app.services.reminder_timezone import TimeZone, calendar_entries, owner_zone, profile_zone
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.services.ranges import range_status
from app.services.food import FoodContext, answer
from app.services.history import Reading, best_streak, comparison, streak
from app.services.pdf_service import MAX_PAGES, ReportPage
from app.store import (add_record, current_user, database, decode, digest, encode,
                       new_session, records, hosted)

router = APIRouter(prefix="/api/v1")
hasher = PasswordHasher()


def today(owner):
    with database() as db:
        return datetime.now(owner_zone(db, owner)).date()


class Credentials(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=128)


class Profile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    birthday: date | None = None


class Registration(Credentials):
    reminder_timezone: TimeZone | None = None
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")


@router.post("/signup")
def signup(data: Registration, request: Request, response: Response):
    email = data.email.casefold()
    profile = dict(email=email, name=data.name.strip(), birthday=None)
    if data.reminder_timezone:
        profile["reminder_timezone"] = data.reminder_timezone
    profile = encode(profile)
    password = hasher.hash(data.password)
    with database() as db:
        row = db.execute("INSERT INTO users(email,password,profile) VALUES(?,?,?) "
                         "ON CONFLICT(email) DO NOTHING RETURNING id",
                         (digest(email), password, profile)).fetchone()
        if not row:
            raise HTTPException(409, "Email already registered. Try signing in.")
        owner = row["id"]
        new_session(db, response, owner, request.cookies.get("mb_session", ""))
    return {"id": owner}


def lock_account(db, column: str, value):
    if not hosted:
        db.execute("BEGIN IMMEDIATE")
    # Callers supply one of the two internal column names, never request input.
    statement = f"SELECT id,password FROM users WHERE {column}=?"
    return db.execute(statement + (" FOR UPDATE" if hosted else ""), (value,)).fetchone()


def password_matches(user, password: str) -> bool:
    try:
        return bool(user and hasher.verify(user["password"], password))
    except VerifyMismatchError:
        return False


LOGIN_LIMIT = 10
LOGIN_WINDOW = 300


@router.post("/login")
def login(data: Credentials, request: Request, response: Response):
    with database() as db:
        user = lock_account(db, "email", digest(data.email.casefold()))
        if user:
            owner = user["id"]
            now = int(time.time())
            failures = db.execute("SELECT attempts,until_at FROM login_failures WHERE owner=? AND until_at>?",
                                  (owner, now)).fetchone()
            if failures and failures["attempts"] >= LOGIN_LIMIT:
                raise HTTPException(429, "Too many attempts. Wait up to five minutes or reset your password.",
                                    headers={"Retry-After": str(failures["until_at"] - now)})
            if password_matches(user, data.password):
                db.execute("DELETE FROM login_failures WHERE owner=?", (owner,))
                new_session(db, response, owner, request.cookies.get("mb_session", ""))
                return {"id": owner}
            db.execute("""INSERT INTO login_failures(owner,attempts,until_at) VALUES(?,?,?)
                ON CONFLICT(owner) DO UPDATE SET attempts=excluded.attempts,until_at=excluded.until_at""",
                (owner, failures["attempts"] + 1 if failures else 1,
                 failures["until_at"] if failures else now + LOGIN_WINDOW))
    # Commit the failed attempt before returning the error.
    raise HTTPException(401, "Email or password is incorrect.")


class RecoverySetup(BaseModel):
    password: str = Field(min_length=8, max_length=128)


class ResetPassword(Credentials):
    code: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/recovery/code")
def generate_recovery_code(data: RecoverySetup, owner: int = Depends(current_user)):
    code = secrets.token_urlsafe(32)
    with database() as db:
        user = lock_account(db, "id", owner)
        if not password_matches(user, data.password):
            raise HTTPException(400, "Current password is incorrect.")
        db.execute(
            "INSERT INTO recovery_codes(owner,digest) VALUES(?,?) "
            "ON CONFLICT(owner) DO UPDATE SET digest=excluded.digest",
            (owner, digest(code)),
        )
    return {"code": code}


@router.post("/recovery/reset")
def reset_password(data: ResetPassword, response: Response):
    code_digest = digest(data.code)
    with database() as db:
        match = db.execute(
            "SELECT u.id FROM users u JOIN recovery_codes r ON r.owner=u.id "
            "WHERE u.email=? AND r.digest=?",
            (digest(data.email.casefold()), code_digest),
        ).fetchone()
        if not match:
            raise HTTPException(400, "Email or recovery code is incorrect.")
        owner = match["id"]
        password = hasher.hash(data.password)
        lock_account(db, "id", owner)
        consumed = db.execute(
            "DELETE FROM recovery_codes WHERE owner=? AND digest=? RETURNING owner",
            (owner, code_digest),
        ).fetchone()
        if not consumed:
            raise HTTPException(400, "Email or recovery code is incorrect.")
        db.execute("DELETE FROM login_failures WHERE owner=?", (owner,))
        db.execute("UPDATE users SET password=? WHERE id=?", (password, owner))
        db.execute("DELETE FROM sessions WHERE owner=?", (owner,))
        db.execute("DELETE FROM email_links WHERE owner=? AND purpose='reset-email'", (owner,))
    response.delete_cookie("mb_session")
    return {"ok": True}


@router.post("/logout")
def logout(request: Request, response: Response):
    with database() as db:
        db.execute("DELETE FROM sessions WHERE token=?", (digest(request.cookies.get("mb_session", "")),))
    response.delete_cookie("mb_session")
    return {"ok": True}


@router.put("/profile")
def edit_profile(data: Profile, owner: int = Depends(current_user)):
    if data.birthday and data.birthday > today(owner):
        raise HTTPException(422, "Choose a birth date in the past.")
    with database() as db:
        lock_account(db, "id", owner)
        profile = decode(db.execute("SELECT profile FROM users WHERE id=?", (owner,)).fetchone()["profile"])
        profile.update(data.model_dump(mode="json"))
        db.execute("UPDATE users SET profile=? WHERE id=?", (encode(profile), owner))
    return {"ok": True}


class ReminderTimeZone(BaseModel):
    reminder_timezone: TimeZone


@router.put("/profile/reminder-timezone")
def set_reminder_timezone(data: ReminderTimeZone, owner: int = Depends(current_user)):
    with database() as db:
        lock_account(db, "id", owner)
        profile = decode(db.execute("SELECT profile FROM users WHERE id=?", (owner,)).fetchone()["profile"])
        profile["reminder_timezone"] = data.reminder_timezone
        db.execute("UPDATE users SET profile=? WHERE id=?", (encode(profile), owner))
    return {"ok": True, "scheduled": schedule_reminder(owner)}


def account_snapshot(owner: int):
    with database() as db:
        # The hosted connection starts its transaction on the first query.
        if hosted:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        else:
            db.execute("BEGIN")
        user = db.execute("SELECT profile FROM users WHERE id=?", (owner,)).fetchone()
        if not user:
            raise HTTPException(401, "Sign in to continue.")
        profile = decode(user["profile"])
        zone = profile_zone(profile)
        day = datetime.now(zone).date()
        verified = db.execute("SELECT owner FROM verified_emails WHERE owner=?", (owner,)).fetchone() is not None
        reports = records(db, owner, "reports")
        for report in reports:
            for row in report["rows"]:
                row["status"] = range_status(row["value"], row["unit"], row["reference"])
        family = records(db, owner, "family")
        medicines = records(db, owner, "medicines")
        for med in medicines:
            days = {r["day"] for r in db.execute("SELECT day FROM logs WHERE medicine=?", (med["id"],))}
            med["streak"] = streak(days, day)
            med["days"] = sorted(days)
            dosing.history(db, med, day.isoformat())
            med["best_streak"] = best_streak(med["days"])
    return dict({**profile, "reminder_timezone": zone.key}, email_verified=verified, id=owner, today=day, medicines=medicines, family=family,
                reports=sorted(reports, key=lambda report: report["date"], reverse=True))


@router.get("/home")
def home(owner: int = Depends(current_user)):
    return account_snapshot(owner)


@router.get("/account/export")
def export_account(response: Response, owner: int = Depends(current_user)):
    response.headers["Content-Disposition"] = 'attachment; filename="pulsequire-export.json"'
    return account_snapshot(owner)


@router.delete("/account")
def delete_account(data: RecoverySetup, response: Response, owner: int = Depends(current_user)):
    with database() as db:
        user = lock_account(db, "id", owner)
        if not password_matches(user, data.password):
            raise HTTPException(400, "Current password is incorrect.")
        # Foreign-key cascades remove sessions, codes, saved records and medicine logs.
        db.execute("DELETE FROM users WHERE id=?", (owner,))
    response.delete_cookie("mb_session")
    return {"ok": True}


class FamilyMember(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)


@router.post("/family")
def create_family_member(data: FamilyMember, owner: int = Depends(current_user)):
    return {"id": add_record(owner, "family", data.model_dump())}


@router.delete("/family/{member_id}")
def delete_family_member(member_id: int, owner: int = Depends(current_user)):
    with database() as db:
        lock_account(db, "id", owner)
        if any(report.get("family_id") == member_id for report in records(db, owner, "reports")):
            raise HTTPException(409, "Delete this profile’s saved reports before removing it.")
        db.execute("DELETE FROM records WHERE id=? AND owner=? AND kind='family'", (member_id, owner))
    return {"ok": True}


class Report(BaseModel):
    title: str = Field(min_length=1, max_length=150, pattern=r"\S")
    collected: date
    pages: list[ReportPage] = Field(min_length=1, max_length=MAX_PAGES)
    rows: list[Reading] = Field(max_length=500)
    confirmed: bool
    family_id: int | None = Field(default=None, gt=0)


@router.post("/reports")
def save_report(data: Report, owner: int = Depends(current_user)):
    if not data.confirmed or data.collected > today(owner):
        raise HTTPException(422, "Review the values and check the report date.")
    if len({r.name.casefold() for r in data.rows}) != len(data.rows):
        raise HTTPException(422, "Give each test a distinct name.")
    if any(row.page not in {p.page for p in data.pages} for row in data.rows):
        raise HTTPException(422, "Check the source page.")
    payload = data.model_dump(exclude={"collected", "confirmed"})
    payload["date"] = data.collected.isoformat()
    if data.family_id is None:
        return {"id": add_record(owner, "reports", payload)}
    with database() as db:
        lock_account(db, "id", owner)
        member = db.execute("SELECT id FROM records WHERE id=? AND owner=? AND kind='family'",
                            (data.family_id, owner)).fetchone()
        if member is None:
            raise HTTPException(404, "Family profile unavailable.")
        row = db.execute("INSERT INTO records(owner,kind,payload) VALUES(?,?,?) RETURNING id",
                         (owner, "reports", encode(payload))).fetchone()
    return {"id": row["id"]}


@router.get("/compare")
def compare(first: int, second: int, owner: int = Depends(current_user)):
    with database() as db:
        reports = {r["id"]: r for r in records(db, owner, "reports")}
    if first not in reports or second not in reports or first == second:
        raise HTTPException(400, "Select two different reports.")
    if reports[first].get("family_id") != reports[second].get("family_id"):
        raise HTTPException(400, "Choose two reports for the same person.")
    older, newer = sorted([reports[first], reports[second]], key=lambda r: (r["date"], r["id"]))
    return dict(older=older["id"], newer=newer["id"], changes=comparison(older, newer))


def schedule_reminder(owner):
    try:
        push.schedule(push.times(owner))
    except httpx.HTTPError:
        notification_failure("account_schedule")
        return False
    return True


@router.post("/medicines")
def add_medicine(data: Medicine, owner: int = Depends(current_user)):
    with database() as db:
        lock_account(db, "id", owner)
        started = datetime.now(owner_zone(db, owner)).date().isoformat()
        medicine = dict(data.model_dump(), started=started)
        record_id = db.execute("INSERT INTO records(owner,kind,payload) VALUES(?,?,?) RETURNING id",
                               (owner, "medicines", encode(medicine))).fetchone()["id"]
        dosing.save_day(db, record_id, started, medicine, {})
    return {"id": record_id, "scheduled": schedule_reminder(owner)}


@router.get("/medicines/{record_id}/calendar")
def medicine_calendar(record_id: int, owner: int = Depends(current_user)):
    with database() as db:
        row = db.execute("SELECT payload FROM records WHERE owner=? AND id=? AND kind='medicines'",
                         (owner, record_id)).fetchone()
        if not row:
            raise HTTPException(404, "Medicine unavailable.")
        med = decode(row["payload"])
        zone = owner_zone(db, owner)
        now = time.time()
        day = datetime.fromtimestamp(now, zone).date().isoformat()
        logged = dosing.daily(db, record_id, day, med)
    return Response(calendar_entries(dosing.slots(med), list(logged), now, zone), media_type="text/calendar",
                    headers={"Content-Disposition": 'attachment; filename="pulsequire-daily.ics"'})


class CheckIn(BaseModel):
    time: Clock | None = None
    day: date
    taken: bool


@router.put("/medicines/{record_id}")
def log(record_id: int, data: CheckIn, owner: int = Depends(current_user)):
    with database() as db:
        if hosted:
            lock_account(db, "id", owner)
        med = dosing.locked_medicine(db, owner, record_id)
        if data.day != datetime.now(owner_zone(db, owner)).date():
            raise HTTPException(409, "The date changed. Refresh to log today.")
        times = dosing.slots(med)
        minute = data.time or (times[0] if len(times) == 1 else None)
        if minute not in times:
            raise HTTPException(409, "Refresh and select a scheduled time.")
        day = data.day.isoformat()
        taken = dosing.daily(db, record_id, day, med)
        if data.taken != (minute in taken):
            dosing.adjust(med, taken, minute, data.taken)
            dosing.update(db, record_id, med)
            dosing.save_day(db, record_id, day, med, taken)
    return {"ok": True}


@router.delete("/records/{record_id}")
def remove(record_id: int, owner: int = Depends(current_user)):
    with database() as db:
        db.execute("DELETE FROM records WHERE id=? AND owner=? AND kind IN ('reports', 'medicines')", (record_id, owner))
    return {"ok": True}


class Question(BaseModel):
    context: FoodContext | None = None
    question: str = Field(min_length=1, max_length=500)


@router.post("/food")
def food(data: Question, owner: int = Depends(current_user)):
    return answer(data.question, data.context)


@router.patch("/medicines/{record_id}")
def edit_medicine(record_id: int, data: Medicine, owner: int = Depends(current_user)):
    with database() as db:
        if hosted:
            lock_account(db, "id", owner)
        med = dosing.locked_medicine(db, owner, record_id)
        day = datetime.now(owner_zone(db, owner)).date().isoformat()
        taken = dosing.daily(db, record_id, day, med)
        if taken and len(dosing.slots(med)) == len(data.times) == 1:
            taken = {data.time: next(iter(taken.values()))}
        if set(taken) - set(data.times):
            raise HTTPException(409, "Keep today’s logged times or undo those check-ins before removing them.")
        current = med.get("inventory")
        if "inventory" in data.model_fields_set and data.expected_stock != (current and current["stock"]):
            raise HTTPException(409, "Stock changed. Refresh before editing this schedule.")
        changes = data.model_dump()
        if "inventory" not in data.model_fields_set:
            changes.pop("inventory")
        if "times" not in data.model_fields_set and len(dosing.slots(med)) > 1:
            raise HTTPException(409, "Refresh to edit all scheduled doses.")
        med.update(changes)
        dosing.update(db, record_id, med)
        dosing.save_day(db, record_id, day, med, taken)
    return {"ok": True, "scheduled": schedule_reminder(owner)}

class Refill(BaseModel):
    amount: int = Field(gt=0, le=1000000, strict=True)
    expected_stock: int = Field(ge=0, strict=True)


@router.post("/medicines/{record_id}/refill")
def refill(record_id: int, data: Refill, owner: int = Depends(current_user)):
    with database() as db:
        med = dosing.locked_medicine(db, owner, record_id)
        inventory = med.get("inventory")
        if not inventory or inventory["stock"] != data.expected_stock:
            raise HTTPException(409, "Stock changed. Refresh before adding another refill.")
        if inventory["stock"] + data.amount > 1000000:
            raise HTTPException(422, "Check the refill quantity.")
        inventory["stock"] += data.amount
        dosing.update(db, record_id, med)
    return {"ok": True}
