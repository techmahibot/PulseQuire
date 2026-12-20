import base64
import logging
import os
import secrets
import time
from dataclasses import dataclass, field
from email.headerregistry import Address
from email.message import EmailMessage
from urllib.parse import urlsplit

import httpx

from app.store import database, digest

VERIFICATION = "verify-email"
PASSWORD_RESET = "reset-email"
EXPIRY_SECONDS = {VERIFICATION: 24 * 60 * 60, PASSWORD_RESET: 30 * 60}
SEND_INTERVAL = 90
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"
GMAIL_SEND_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class GmailSettings:
    origin: str
    sender: str
    client_id: str = field(repr=False)
    client_secret: str = field(repr=False)
    refresh_token: str = field(repr=False)


def mail_settings() -> GmailSettings | None:
    origin = os.getenv("MEDIBRIDGE_WEB_ORIGIN", "").rstrip("/")
    sender = os.getenv("MEDIBRIDGE_EMAIL_FROM")
    client_id = os.getenv("GMAIL_OAUTH_CLIENT_ID")
    secret = os.getenv("GMAIL_OAUTH_CLIENT_SECRET")
    refresh_token = os.getenv("GMAIL_OAUTH_REFRESH_TOKEN")
    if not sender or not client_id or not secret or not refresh_token:
        return None
    try:
        Address(addr_spec=sender)
        parsed = urlsplit(origin)
    except ValueError:
        return None
    if not parsed.hostname or parsed.path or parsed.query or parsed.fragment or parsed.username:
        return None
    if parsed.scheme != "https" and not (
        parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
    ):
        return None
    return GmailSettings(origin, sender, client_id, secret, refresh_token)


def access_token(settings: GmailSettings) -> str:
    response = httpx.post(TOKEN_ENDPOINT, data={
        "client_id": settings.client_id,
        "client_secret": settings.client_secret,
        "refresh_token": settings.refresh_token,
        "grant_type": "refresh_token",
    }, timeout=5)
    response.raise_for_status()
    try:
        token = response.json()["access_token"]
    except (KeyError, TypeError, ValueError) as error:
        raise httpx.RequestError("Google returned an invalid token response.") from error
    if not isinstance(token, str) or not token:
        raise httpx.RequestError("Google returned an invalid access token.")
    return token


def send_link(settings: GmailSettings, email: str, purpose: str, token: str) -> None:
    verify = purpose == VERIFICATION
    subject = "Verify your PulseQuire email" if verify else "Reset your PulseQuire password"
    lifetime = "24 hours" if verify else "30 minutes"
    message = EmailMessage()
    message["From"] = Address("PulseQuire", addr_spec=settings.sender)
    message["To"] = email
    message["Subject"] = subject
    message.set_content(f"{subject}\n\n{settings.origin}/#{purpose}={token}\n\n"
                        f"This link expires in {lifetime}. If you did not request it, ignore this email.")
    raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
    response = httpx.post(
        GMAIL_SEND_ENDPOINT,
        headers={"Authorization": f"Bearer {access_token(settings)}"},
        json={"raw": raw},
        timeout=5,
    )
    response.raise_for_status()


def issue_link(owner, email, purpose, settings):
    now = int(time.time())
    token = secrets.token_urlsafe(32)
    token_digest = digest(token)
    with database() as db:
        issued = db.execute(
            "INSERT INTO email_links(owner,purpose,digest,expires,sent_at) VALUES(?,?,?,?,?) "
            "ON CONFLICT(owner,purpose) DO UPDATE SET digest=excluded.digest,"
            "expires=excluded.expires,sent_at=excluded.sent_at "
            "WHERE email_links.sent_at<=? RETURNING owner",
            (owner, purpose, token_digest, now + EXPIRY_SECONDS[purpose], now, now - SEND_INTERVAL),
        ).fetchone()
    if not issued:
        return False
    try:
        send_link(settings, email, purpose, token)
    except httpx.HTTPError as error:
        status = error.response.status_code if isinstance(error, httpx.HTTPStatusError) else "network"
        logger.warning("PulseQuire Gmail delivery could not be confirmed (%s).", status)
        # Keep the send cooldown even if the provider rejects the message.
        with database() as db:
            db.execute("UPDATE email_links SET expires=0 WHERE digest=?", (token_digest,))
        return False
    return True


def find_link(db, token, purpose, now):
    return db.execute("SELECT owner FROM email_links WHERE digest=? AND purpose=? AND expires>?",
                      (digest(token), purpose, now)).fetchone()


def consume_link(db, token, purpose, now):
    return db.execute("DELETE FROM email_links WHERE digest=? AND purpose=? AND expires>? RETURNING owner",
                      (digest(token), purpose, now)).fetchone()
