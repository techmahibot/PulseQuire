import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from cryptography.fernet import Fernet
from fastapi import HTTPException, Request

hosted = bool(os.getenv("VERCEL") or os.getenv("MEDIBRIDGE_POSTGRES_URL"))
if hosted:
    import psycopg
    from psycopg.rows import dict_row

    database_url = os.getenv("MEDIBRIDGE_POSTGRES_URL") or os.environ["DATABASE_URL"]
    cipher = Fernet(os.environ["MEDIBRIDGE_RECORD_KEY"].encode())
else:
    folder = Path(os.getenv("MEDIBRIDGE_DATA", Path(__file__).resolve().parents[1] / "private"))
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = folder / "records.key"
    if not key.exists():
        with key.open("xb") as stream:
            key.chmod(0o600)
            stream.write(Fernet.generate_key())
    cipher = Fernet(key.read_bytes())


class PostgresConnection:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, statement, params=()):
        return self.connection.execute(statement.replace("?", "%s"), params)


@contextmanager
def database():
    if hosted:
        with psycopg.connect(database_url, row_factory=dict_row, connect_timeout=10) as conn:
            yield PostgresConnection(conn)
        return
    db = sqlite3.connect(folder / "accounts.db", timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    try:
        with db:
            yield db
    finally:
        db.close()


schema = """
        CREATE TABLE IF NOT EXISTS users(
          id INTEGER PRIMARY KEY, email TEXT UNIQUE, password TEXT, profile BLOB);
        CREATE TABLE IF NOT EXISTS login_failures(
          owner INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
          attempts INTEGER NOT NULL, until_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(
          token TEXT PRIMARY KEY, owner INTEGER REFERENCES users ON DELETE CASCADE, expires INTEGER);
        CREATE TABLE IF NOT EXISTS recovery_codes(
          owner INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS verified_emails(
          owner INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, verified_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS email_links(
          owner INTEGER REFERENCES users ON DELETE CASCADE, purpose TEXT, digest TEXT UNIQUE NOT NULL,
          expires INTEGER NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY(owner,purpose));
        CREATE TABLE IF NOT EXISTS records(
          id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER REFERENCES users ON DELETE CASCADE,
          kind TEXT, payload BLOB);
        CREATE INDEX IF NOT EXISTS by_owner ON records(owner,kind);
        CREATE TABLE IF NOT EXISTS family_access(
          profile_id INTEGER REFERENCES records ON DELETE CASCADE,
          viewer_id INTEGER REFERENCES users ON DELETE CASCADE,
          granted_at INTEGER NOT NULL, PRIMARY KEY(profile_id,viewer_id));
        CREATE INDEX IF NOT EXISTS family_access_by_viewer ON family_access(viewer_id);
        CREATE TABLE IF NOT EXISTS push_devices(
          endpoint_hash TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
          subscription BLOB NOT NULL, last_slot TEXT);
        CREATE INDEX IF NOT EXISTS push_by_owner ON push_devices(owner);
        CREATE TABLE IF NOT EXISTS push_checks(
          endpoint_hash TEXT PRIMARY KEY REFERENCES push_devices(endpoint_hash) ON DELETE CASCADE,
          ticket TEXT UNIQUE NOT NULL, due INTEGER NOT NULL, claimed INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS dose_checks(
          medicine INTEGER REFERENCES records ON DELETE CASCADE, day TEXT, payload BLOB NOT NULL,
          PRIMARY KEY(medicine,day));
        CREATE TABLE IF NOT EXISTS logs(
          medicine INTEGER REFERENCES records ON DELETE CASCADE, day TEXT, PRIMARY KEY(medicine,day));
"""
with database() as db:
    if hosted:
        db.execute("SELECT pg_advisory_xact_lock(16408025)")
        schema = schema.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
        schema = schema.replace("id INTEGER PRIMARY KEY", "id SERIAL PRIMARY KEY")
        schema = schema.replace(" BLOB", " BYTEA")
        for statement in schema.split(";"):
            if statement.strip():
                db.execute(statement)
    else:
        db.executescript(schema)


def encode(data):
    return cipher.encrypt(json.dumps(data).encode())


def decode(blob):
    return json.loads(cipher.decrypt(blob))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def current_user(request: Request) -> int:
    token = digest(request.cookies.get("mb_session", ""))
    with database() as db:
        row = db.execute("SELECT owner FROM sessions WHERE token=? AND expires>?", (token, int(time.time()))).fetchone()
    if not row:
        raise HTTPException(401, "Sign in to continue.")
    if request.headers.get("x-account", str(row["owner"])) != str(row["owner"]):
        raise HTTPException(409, "Account changed. Refresh the page.")
    return row["owner"]


def new_session(db, response, owner, old_cookie):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=? OR token=?", (int(time.time()), digest(old_cookie)))
    db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), owner, int(time.time()) + 86400))
    response.set_cookie("mb_session", token, httponly=True, secure=hosted or bool(os.getenv("MEDIBRIDGE_WEB_ORIGIN")), samesite="strict", max_age=86400)


def add_record(owner, kind, payload):
    with database() as db:
        return db.execute("INSERT INTO records(owner,kind,payload) VALUES(?,?,?) RETURNING id",
                          (owner, kind, encode(payload))).fetchone()["id"]


def records(db, owner, kind):
    rows = db.execute("SELECT id,payload FROM records WHERE owner=? AND kind=? ORDER BY id DESC",
                      (owner, kind))
    return [dict(decode(row["payload"]), id=row["id"]) for row in rows]
