import time

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from app.controllers.account import hasher, lock_account
from app.services import account_email as email
from app.store import current_user, database, decode, digest

router = APIRouter(prefix="/api/v1")


class Address(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)


class EmailLink(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


class EmailPasswordReset(EmailLink):
    password: str = Field(min_length=8, max_length=128)


@router.get("/auth/options")
def auth_options():
    return {"email_available": email.mail_settings() is not None}


def require_delivery():
    settings = email.mail_settings()
    if not settings:
        raise HTTPException(503, "Email delivery is unavailable. Use a saved recovery code to reset your password.")
    return settings


@router.post("/email/verification/request", status_code=202)
def request_verification(tasks: BackgroundTasks, owner: int = Depends(current_user)):
    settings = require_delivery()
    with database() as db:
        user = db.execute(
            "SELECT u.profile, v.owner AS verified FROM users u "
            "LEFT JOIN verified_emails v ON u.id=v.owner WHERE u.id=?", (owner,),
        ).fetchone()
    if user and not user["verified"]:
        tasks.add_task(email.issue_link, owner, decode(user["profile"])["email"], email.VERIFICATION, settings)
    return {"ok": True}


def send_recovery_when_eligible(address, settings):
    with database() as db:
        user = db.execute("SELECT u.id,u.profile FROM users u JOIN verified_emails v ON v.owner=u.id "
                          "WHERE u.email=?", (digest(address.casefold()),)).fetchone()
    if user:
        email.issue_link(user["id"], decode(user["profile"])["email"], email.PASSWORD_RESET, settings)


@router.post("/email/recovery/request", status_code=202)
def request_recovery(data: Address, tasks: BackgroundTasks):
    tasks.add_task(send_recovery_when_eligible, data.email, require_delivery())
    return {"ok": True}


def invalid_link(purpose):
    if purpose == email.VERIFICATION:
        return HTTPException(400, "This verification link is no longer active. Sign in and check your profile. "
                                  "Request a new link only if your email is still unverified.")
    return HTTPException(400, "This link has expired or already been used. Request a new one.")


def lock_link_owner(db, token, purpose):
    link = email.find_link(db, token, purpose, int(time.time()))
    if not link or not lock_account(db, "id", link["owner"]):
        raise invalid_link(purpose)
    return link["owner"]


def consume_or_reject(db, token, purpose, now):
    if not email.consume_link(db, token, purpose, now):
        raise invalid_link(purpose)


@router.post("/email/verification/confirm")
def confirm_verification(data: EmailLink):
    with database() as db:
        owner = lock_link_owner(db, data.token, email.VERIFICATION)
        now = int(time.time())
        consume_or_reject(db, data.token, email.VERIFICATION, now)
        db.execute("INSERT INTO verified_emails(owner,verified_at) VALUES(?,?) ON CONFLICT(owner) DO NOTHING",
                   (owner, now))
    return {"ok": True}


@router.post("/email/recovery/confirm")
def confirm_recovery(data: EmailPasswordReset, response: Response):
    with database() as db:
        owner = lock_link_owner(db, data.token, email.PASSWORD_RESET)
        consume_or_reject(db, data.token, email.PASSWORD_RESET, int(time.time()))
        db.execute("DELETE FROM login_failures WHERE owner=?", (owner,))
        db.execute("UPDATE users SET password=? WHERE id=?", (hasher.hash(data.password), owner))
        db.execute("DELETE FROM sessions WHERE owner=?", (owner,))
        db.execute("DELETE FROM recovery_codes WHERE owner=?", (owner,))
    response.delete_cookie("mb_session")
    return {"ok": True}
