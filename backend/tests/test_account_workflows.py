from datetime import date, timedelta

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient


@pytest.fixture
def accounts(tmp_path, monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("MEDIBRIDGE_POSTGRES_URL", raising=False)
    monkeypatch.delenv("MEDIBRIDGE_WEB_ORIGIN", raising=False)
    monkeypatch.setenv("MEDIBRIDGE_DATA", str(tmp_path))
    from app import store
    from app.main import app

    monkeypatch.setattr(store, "folder", tmp_path)
    monkeypatch.setattr(store, "cipher", Fernet(Fernet.generate_key()))
    with store.database() as db:
        db.executescript(store.schema)

    with TestClient(app) as owner, TestClient(app) as other:
        for client, name in [(owner, "owner"), (other, "other")]:
            response = client.post("/api/v1/signup", json={
                "name": name, "email": f"{name}@example.invalid", "password": "test-password",
            })
            assert response.status_code == 200
        yield owner, other


def test_save_and_compare_reviewed_reports(accounts):
    owner, other = accounts
    today = date.fromisoformat(owner.get("/api/v1/home").json()["today"])
    payload = {
        "title": "Fictional CBC",
        "collected": (today - timedelta(days=1)).isoformat(),
        "confirmed": False,
        "pages": [{"page": 2, "text": "Haemoglobin | 10.5 | g/dL | 12-15"}],
        "rows": [{"name": "Haemoglobin", "value": "10.5", "unit": "g/dL", "reference": "12-15", "page": 2}],
    }
    assert owner.post("/api/v1/reports", json=payload).status_code == 422
    assert owner.get("/api/v1/home").json()["reports"] == []
    payload["confirmed"] = True
    older = owner.post("/api/v1/reports", json=payload).json()["id"]
    payload["rows"][0]["value"] = "12"
    payload["collected"] = today.isoformat()
    newer = owner.post("/api/v1/reports", json=payload).json()["id"]
    saved = owner.get("/api/v1/home").json()["reports"]
    assert [(row["id"], row["rows"][0]["status"]) for row in saved] == [(newer, "within"), (older, "below")]
    assert saved[0]["rows"][0]["page"] == 2
    params = {"first": newer, "second": older}
    comparison = owner.get("/api/v1/compare", params=params).json()
    assert (comparison["older"], comparison["newer"]) == (older, newer)
    assert comparison["changes"][0]["change"] == "+1.5"
    assert comparison["changes"][0]["statuses"] == ["below", "within"]
    assert other.get("/api/v1/compare", params=params).status_code == 400
    assert other.get("/api/v1/home").json()["reports"] == []


def test_medicine_check_in_is_private_and_idempotent(accounts):
    owner, other = accounts
    day = owner.get("/api/v1/home").json()["today"]
    medicine = owner.post("/api/v1/medicines", json={
        "name": "Demo medicine", "time": "08:00", "note": "",
    }).json()["id"]
    path = f"/api/v1/medicines/{medicine}"
    check_in = {"day": day, "taken": True}
    assert other.put(path, json=check_in).status_code == 404
    for _ in range(2):
        assert owner.put(path, json=check_in).status_code == 200
    logged = owner.get("/api/v1/home").json()["medicines"][0]
    assert (logged["days"], logged["streak"]) == ([day], 1)
    assert owner.put(path, json={**check_in, "taken": False}).status_code == 200
    assert owner.get("/api/v1/home").json()["medicines"][0]["streak"] == 0


def test_missed_day_breaks_streak():
    from app.services.history import streak

    today = date(2026, 12, 12)
    assert streak({"2026-12-10", "2026-12-11"}, today) == 2
    assert streak({"2026-12-10", "2026-12-12"}, today) == 1
    assert streak({"2026-12-10"}, today) == 0


def test_recovery_code_is_single_use_and_revokes_existing_sessions(accounts):
    owner, other = accounts
    email = "owner@example.invalid"
    credentials = {"email": email, "password": "test-password"}
    route = "/api/v1/recovery"
    assert owner.post(route + "/code", json={"password": "wrong-password"}).status_code == 400
    old = owner.post(route + "/code", json={"password": credentials["password"]}).json()["code"]
    current = owner.post(route + "/code", json={"password": credentials["password"]}).json()["code"]
    payload = {"email": email, "password": "test-password-new"}
    assert other.post(route + "/reset", json={**payload, "code": old}).status_code == 400
    assert other.post(route + "/reset", json={
        **payload, "email": "other@example.invalid", "code": current,
    }).status_code == 400

    with TestClient(owner.app) as signed_out:
        assert signed_out.post(route + "/code", json={"password": credentials["password"]}).status_code == 401
        assert signed_out.post(route + "/reset", json={**payload, "code": current}).status_code == 200
        assert owner.get("/api/v1/home").status_code == 401
        assert other.get("/api/v1/home").status_code == 200
        assert signed_out.post(route + "/reset", json={**payload, "code": current}).status_code == 400
        assert signed_out.post("/api/v1/login", json=credentials).status_code == 401
        assert signed_out.post("/api/v1/login", json=payload).status_code == 200
        assert signed_out.get("/api/v1/home").json()["email"] == email


def test_export_and_delete_are_owner_scoped(accounts):
    from app.store import database, digest

    owner, other = accounts
    for client in (owner, other):
        assert client.post("/api/v1/medicines", json={
            "name": "Fictional medicine", "time": "08:00", "note": "",
        }).status_code == 200
    account = owner.get("/api/v1/home").json()
    medicine_id = account["medicines"][0]["id"]
    codes = owner.post("/api/v1/recovery/code", json={"password": "test-password"})
    assert codes.status_code == 200
    check_in = {"day": account["today"], "taken": True}
    assert owner.put(f"/api/v1/medicines/{medicine_id}", json=check_in).status_code == 200

    history = [(date.fromisoformat(check_in["day"]) - timedelta(days=offset)).isoformat()
               for offset in range(1, 10)]
    with database() as db:
        for day in history:
            db.execute("INSERT INTO logs VALUES(?,?)", (medicine_id, day))

    exported = owner.get("/api/v1/account/export")
    assert exported.status_code == 200
    assert "attachment;" in exported.headers["content-disposition"]
    assert exported.json()["email"] == "owner@example.invalid"
    assert len(account["medicines"]) == len(exported.json()["medicines"]) == 1
    assert len(exported.json()["medicines"][0]["days"]) == 10
    assert owner.get("/api/v1/home").json()["medicines"][0]["days"] == exported.json()["medicines"][0]["days"]
    assert "password" not in exported.json()

    assert owner.request("DELETE", "/api/v1/account", json={"password": "wrong-password"}).status_code == 400
    assert owner.request("DELETE", "/api/v1/account", json={"password": "test-password"}).status_code == 200
    assert owner.get("/api/v1/account/export").status_code == 401
    assert len(other.get("/api/v1/home").json()["medicines"]) == 1

    with database() as db:
        assert db.execute("SELECT id FROM users WHERE email=?", (digest(account["email"]),)).fetchone() is None
        assert db.execute("SELECT id FROM records WHERE owner=?", (account["id"],)).fetchone() is None
        assert db.execute("SELECT day FROM logs WHERE medicine=?", (medicine_id,)).fetchone() is None
        assert db.execute("SELECT digest FROM recovery_codes WHERE owner=?", (account["id"],)).fetchone() is None
        assert db.execute("SELECT token FROM sessions WHERE owner=?", (account["id"],)).fetchone() is None


def test_uploaded_file_requires_processing_acknowledgement(accounts):
    from pathlib import Path

    owner, _ = accounts
    sample = Path(__file__).resolve().parents[2] / "samples/01-standard.pdf"
    files = {"file": ("sample.pdf", sample.read_bytes(), "application/pdf")}
    assert owner.post("/api/v1/reports/upload", files=files).status_code == 400
    response = owner.post("/api/v1/reports/upload", files=files, data={"acknowledged": "true"})
    assert response.status_code == 200
    assert response.json()["rows"][0]["value"] == "10.5"


def test_family_reports_are_owner_scoped_and_compare_within_one_profile(accounts):
    owner, other = accounts
    profile = owner.post("/api/v1/family", json={"name": "Fictional Relative"})
    assert profile.status_code == 200
    member = profile.json()["id"]
    assert other.get("/api/v1/home").json()["family"] == []
    payload = {
        "title": "Demo family report", "collected": owner.get("/api/v1/home").json()["today"],
        "pages": [{"page": 1, "text": "Fictional test"}], "rows": [], "confirmed": True,
    }
    assert other.post("/api/v1/reports", json={**payload, "family_id": member}).status_code == 404
    own = owner.post("/api/v1/reports", json=payload).json()["id"]
    relative = owner.post("/api/v1/reports", json={**payload, "family_id": member}).json()["id"]
    assert owner.get("/api/v1/compare", params={"first": own, "second": relative}).status_code == 400
    assert owner.delete(f"/api/v1/family/{member}").status_code == 409
    assert owner.delete(f"/api/v1/records/{member}").status_code == 200
    assert owner.get("/api/v1/home").json()["family"][0]["id"] == member
    assert owner.get("/api/v1/account/export").json()["reports"][0]["family_id"] == member
    assert owner.delete(f"/api/v1/records/{relative}").status_code == 200
    assert owner.delete(f"/api/v1/family/{member}").status_code == 200
    assert owner.get("/api/v1/home").json()["family"] == []


def test_validation_errors_do_not_echo_submitted_credentials(accounts):
    owner, _ = accounts
    response = owner.post("/api/v1/recovery/reset", json={
        "email": "private-example@example.invalid", "password": "secret", "code": "another-secret",
    })
    assert response.status_code == 422
    assert "secret" not in response.text
    assert "private-example@example.invalid" not in response.text
    assert all(set(error) == {"loc", "msg", "type"} for error in response.json()["detail"])


def test_email_links_verify_and_reset_without_exposing_account_existence(accounts, monkeypatch):
    from app.services import account_email
    from app.store import database

    owner, other = accounts
    sent = []
    monkeypatch.setattr(account_email, "mail_settings", lambda: ("https://demo.example.invalid", "fake-key", "tests@example.invalid"))
    monkeypatch.setattr(account_email, "send_link", lambda _, address, purpose, token: sent.append((address, purpose, token)))

    recovery = "/api/v1/email/recovery/"
    verification = "/api/v1/email/verification/"
    assert not owner.get("/api/v1/home").json()["email_verified"]
    assert owner.post(verification + "request").status_code == 202
    assert owner.post(verification + "request").status_code == 202
    assert len(sent) == 1
    address, purpose, link = sent[-1]
    assert (address, purpose) == ("owner@example.invalid", "verify-email")

    assert other.post(recovery + "confirm", json={"token": link, "password": "new-test-password"}).status_code == 400
    assert other.post(verification + "confirm", json={"token": link}).status_code == 200
    assert owner.get("/api/v1/home").json()["email_verified"] is True
    assert other.get("/api/v1/home").json()["email_verified"] is False
    repeat = other.post(verification + "confirm", json={"token": link})
    assert repeat.status_code == 400
    assert "check your profile" in repeat.json()["detail"]
    assert owner.get("/api/v1/home").json()["email_verified"] is True

    known = other.post(recovery + "request", json={"email": address})
    unknown = other.post(recovery + "request", json={"email": "missing@example.invalid"})
    unverified = other.post(recovery + "request", json={"email": "other@example.invalid"})
    assert all(r.status_code == 202 and r.json() == known.json() for r in (known, unknown, unverified))
    assert len(sent) == 2
    reset = {"token": sent[-1][2], "password": "new-test-password"}
    with database() as db:
        row = db.execute("SELECT digest FROM email_links WHERE purpose='reset-email'").fetchone()
        assert row["digest"] != reset["token"]
    with TestClient(owner.app) as signed_out:
        assert signed_out.post(recovery + "confirm", json=reset).status_code == 200
        assert signed_out.post(recovery + "confirm", json=reset).status_code == 400
        assert owner.get("/api/v1/home").status_code == 401
        assert signed_out.post("/api/v1/login", json={"email": address, "password": reset["password"]}).status_code == 200


def test_expired_email_links_cannot_verify(accounts, monkeypatch):
    from app.services import account_email
    from app.store import database

    owner, _ = accounts
    sent = []
    monkeypatch.setattr(account_email, "mail_settings", lambda: ("https://demo.example.invalid", "fake-key", "tests@example.invalid"))
    monkeypatch.setattr(account_email, "send_link", lambda *_args: sent.append(_args[-1]))
    assert owner.post("/api/v1/email/verification/request").status_code == 202
    with database() as db:
        db.execute("UPDATE email_links SET expires=0")
    assert owner.post("/api/v1/email/verification/confirm", json={"token": sent[0]}).status_code == 400
    assert owner.get("/api/v1/home").json()["email_verified"] is False


def test_family_sharing_is_verified_read_only_scoped_and_revocable(accounts):
    from app.store import database

    owner, viewer = accounts
    owner_id = owner.get("/api/v1/home").json()["id"]
    viewer_id = viewer.get("/api/v1/home").json()["id"]
    member_id = owner.post("/api/v1/family", json={"name": "Fictional family member"}).json()["id"]
    other_id = owner.post("/api/v1/family", json={"name": "Another private member"}).json()["id"]
    report = {
        "title": "Fictional report", "collected": owner.get("/api/v1/home").json()["today"],
        "confirmed": True, "pages": [{"page": 1, "text": "Source text stays private"}],
        "rows": [{"name": "Example", "value": "4", "unit": "mmol/L", "reference": "3-5", "page": 1}],
    }
    shared_id = owner.post("/api/v1/reports", json={**report, "family_id": member_id}).json()["id"]
    owner.post("/api/v1/reports", json={**report, "family_id": other_id})
    owner.post("/api/v1/reports", json=report)
    invite = {"email": "OTHER@example.invalid", "consent": True}
    share_url = f"/api/v1/family/{member_id}/shares"
    reports_url = f"/api/v1/family/shared/{member_id}/reports"

    assert owner.put(share_url, json=invite).status_code == 403
    with database() as db:
        db.execute("INSERT INTO verified_emails VALUES(?,?)", (owner_id, 1))
    assert owner.put(share_url, json=invite).status_code == 404
    with database() as db:
        db.execute("INSERT INTO verified_emails VALUES(?,?)", (viewer_id, 1))
    assert owner.put(share_url, json={**invite, "consent": "yes"}).status_code == 422
    assert owner.put(share_url, json={**invite, "consent": False}).status_code == 400
    assert viewer.put(share_url, json={"email": "owner@example.invalid", "consent": True}).status_code == 404
    assert owner.put(share_url, json=invite).status_code == 200
    assert owner.put(share_url, json=invite).status_code == 200
    assert len(owner.get("/api/v1/family/sharing").json()["outgoing"]) == 1
    assert viewer.get("/api/v1/family/sharing").json()["incoming"][0]["id"] == member_id
    saved = viewer.get(reports_url).json()
    assert [row["id"] for row in saved] == [shared_id]
    assert set(saved[0]) == {"id", "title", "date", "rows"}
    assert saved[0]["rows"][0]["status"] == "within"
    assert viewer.get(f"/api/v1/family/shared/{other_id}/reports").status_code == 404
    assert viewer.get("/api/v1/account/export").json()["reports"] == []
    assert viewer.delete(f"/api/v1/records/{shared_id}").status_code == 200
    assert len(viewer.get(reports_url).json()) == 1
    assert owner.delete(f"{share_url}/{viewer_id}").status_code == 200
    assert viewer.get(reports_url).status_code == 404
    assert owner.put(share_url, json=invite).status_code == 200
    assert viewer.delete(f"/api/v1/family/shared/{member_id}").status_code == 200
    assert viewer.get(reports_url).status_code == 404


def test_calendar_keeps_older_logs_and_longest_streak(accounts):
    from app.store import database
    owner, other = accounts
    med = owner.post("/api/v1/medicines", json={"name": "Sample", "time": "08:00", "note": ""}).json()["id"]
    today = date.fromisoformat(owner.get("/api/v1/home").json()["today"])
    days = [(today - timedelta(days=i)).isoformat() for i in [*range(40, 30, -1), 1, 0]]
    with database() as db:
        for day in days:
            db.execute("INSERT INTO logs VALUES(?,?)", (med, day))
    saved = owner.get("/api/v1/home").json()["medicines"][0]
    assert saved["days"] == days
    assert saved["streak"] == 2
    assert saved["best_streak"] == 10
    assert other.get("/api/v1/home").json()["medicines"] == []


def test_edit_schedule_preserves_history(accounts):
    owner, other = accounts
    data = {"name": "Example", "time": "08:15", "note": ""}
    med = owner.post("/api/v1/medicines", json=data).json()["id"]
    path = f"/api/v1/medicines/{med}"
    day = owner.get("/api/v1/home").json()["today"]
    initial = owner.get("/api/v1/home").json()["medicines"][0]
    assert initial["checks"][day] == {"times": ["08:15"], "logged": []}
    owner.put(path, json={"day": day, "taken": True})
    assert other.patch(path, json=data).status_code == 404
    assert owner.patch(path, json={**data, "time": "24:15"}).status_code == 422
    assert owner.patch(path, json={**data, "time": "17:30"}).status_code == 200
    saved = owner.get("/api/v1/home").json()["medicines"][0]
    assert (saved["time"], saved["days"], saved["started"]) == ("17:30", [day], day)


@pytest.fixture
def device(accounts, monkeypatch):
    import base64
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    from app.services import push
    for key in ("VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY", "CRON_SECRET", "MEDIBRIDGE_WEB_ORIGIN"):
        monkeypatch.setenv(key, "test-only")
    public = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    monkeypatch.setattr(push, "schedule", lambda slots: None)
    return {"endpoint": "https://fcm.googleapis.com/fcm/send/test",
            "keys": {"p256dh": base64.urlsafe_b64encode(public).decode().rstrip("="), "auth": "A"*22}}


def test_push_devices_are_scoped_and_restricted(accounts, device):
    owner, other = accounts
    path = "/api/v1/push/device"
    assert owner.put(path, json={**device, "endpoint": "https://example.invalid/test"}).status_code == 422
    assert owner.put(path, json=device).status_code == 200
    assert other.put(path, json=device).status_code == 409
    assert other.request("DELETE", path, json=device).status_code == 200
    assert owner.post("/api/v1/push/status", json=device).json()["enabled"]
    assert owner.post("/api/v1/push/dispatch", json={"instant": 1}).status_code == 403
    assert owner.request("DELETE", path, json=device).status_code == 200
    assert not owner.post("/api/v1/push/status", json=device).json()["enabled"]


def test_dispatch_deduplicates_and_checks_current_logs(accounts, device, monkeypatch):
    from app.services import push
    owner, _ = accounts
    from app.services.reminder_timezone import profile_zone, next_instant
    zone = profile_zone({})
    now = push.datetime.now(zone).replace(second=0, microsecond=0)
    owner.put("/api/v1/push/device", json=device).raise_for_status()
    med = owner.post("/api/v1/medicines", json={"time": now.strftime("%H:%M"), "name": "Sample", "note": ""}).json()["id"]
    job = int(now.timestamp())
    sends = []
    monkeypatch.setattr(push, "deliver", lambda sub: sends.append(sub) or 201)
    log = {"day": now.date().isoformat(), "taken": True}
    owner.put(f"/api/v1/medicines/{med}", json=log).raise_for_status()
    assert push.dispatch(job)["sent"] == 0
    owner.put(f"/api/v1/medicines/{med}", json={**log, "taken": False}).raise_for_status()
    assert push.dispatch(job - 600)["sent"] == 0
    assert push.dispatch(job)["sent"] == 1
    assert push.dispatch(job)["sent"] == 0
    assert sends == [device]


@pytest.mark.parametrize("unsubscribe", [False, True])
def test_lock_screen_check(accounts, device, monkeypatch, unsubscribe):
    import httpx
    from app.services import push
    from app.store import database

    owner, other = accounts
    jobs, sends = [], []
    def schedule(url, *, json, **kwargs):
        jobs.append(json)
        return httpx.Response(200, request=httpx.Request("POST", "https://example.invalid"))
    monkeypatch.setattr(push.httpx, "post", schedule)
    monkeypatch.setattr(push, "deliver", lambda sub, test: sends.append((sub, test)) or 201)
    path = "/api/v1/push/"
    owner.put(path + "device", json=device).raise_for_status()
    assert other.post(path + "test", json=device).status_code == 409
    assert owner.post(path + "test", json=device).status_code == 202
    assert owner.post(path + "test", json=device).status_code == 409
    assert len(jobs) == 1 and list(jobs[0]) == ["ticket"]
    delivery = path + "test-delivery"
    assert owner.post(delivery, json=jobs[0]).status_code == 403
    def dispatch():
        return owner.post(delivery, json=jobs[0], headers={"Authorization": "Bearer test-only"}).json()["sent"]
    assert not dispatch()
    with database() as db:
        db.execute("UPDATE push_checks SET due=due-30")
    if unsubscribe:
        owner.request("DELETE", path + "device", json=device).raise_for_status()
        other.put(path + "device", json=device).raise_for_status()
    assert dispatch() is not unsubscribe
    assert not dispatch()
    assert sends == ([] if unsubscribe else [(device, True)])


def test_login_cooldown_is_scoped_and_expires(accounts, monkeypatch):
    from app.controllers import account
    from app.store import database
    monkeypatch.setattr(account, "LOGIN_LIMIT", 2)
    owner, other = accounts
    def login(password, email="owner@example.invalid"):
        return other.post("/api/v1/login", json={"email": email, "password": password})
    assert login("wrong-password").status_code == 401
    assert login("test-password").status_code == 200
    assert login("wrong-password").status_code == 401
    assert login("wrong-password", "OWNER@example.invalid").status_code == 401
    blocked = login("test-password")
    assert blocked.status_code == 429 and 0 < int(blocked.headers["retry-after"]) <= 300
    assert login("test-password", "other@example.invalid").status_code == 200
    with database() as db:
        db.execute("UPDATE login_failures SET until_at=0")
    assert login("test-password").status_code == 200


@pytest.fixture
def visit_report(accounts):
    owner, _ = accounts
    data = {"title": "Visit QA", "collected": "2025-01-02", "confirmed": True,
            "pages": [{"page": 1, "text": "Private source text"}],
            "rows": [{"name": name, "value": "9876", "unit": "mg", "reference": "2-5", "page": 1}
                     for name in ("Glucose", "Private name")]}
    return "/api/v1/reports/" + str(owner.post("/api/v1/reports", json=data).json()["id"])


def test_explanation_is_opt_in_and_minimal(accounts, visit_report, monkeypatch):
    import httpx
    owner, other = accounts
    url = visit_report + "/explain"
    sent = []
    def send(url, **kwargs):
        sent.append(str(kwargs["json"]))
        raise httpx.ConnectError("offline")
    monkeypatch.setenv("GEMINI_API_KEY", "test")
    monkeypatch.setattr(httpx, "post", send)
    assert other.post(url, json={"consent": True}).status_code == 404
    assert owner.post(url, json={"consent": False}).status_code == 400
    assert not sent
    assert owner.post(url, json={"consent": True}).json()["provider"] == "local"
    assert "glucose" in sent[0] and "above" in sent[0]
    assert all(key not in sent[0].lower() for key in ["private", "9876", "visit qa", "2025", "2-5"])


def test_visit_pdf_is_private_and_escapes_notes(accounts, visit_report):
    import pymupdf
    owner, other = accounts
    url = visit_report + "/visit.pdf"
    assert other.post(url, json={}).status_code == 404
    result = owner.post(url, json={"questions": "Check <Glucose> & repeat?", "concerns": "Note " * 299})
    assert result.headers["content-type"] == "application/pdf"
    assert result.headers["cache-control"] == "no-store"
    with pymupdf.open(stream=result.content, filetype="pdf") as doc:
        text = " ".join(" ".join(p.get_text() for p in doc).split())
        assert all(s in text for s in ["Visit QA", "Above range", "9876", "Check <Glucose> & repeat?", "Source p. 1"])
        assert "Private source" not in text and "owner@example" not in text
        assert text.count("Note") == 299


def test_multiple_doses_inventory_and_undo(accounts):
    owner, other = accounts
    data = dict(name="Sample", time="08:00", times=["08:00", "19:00"], note="",
                inventory=dict(stock=3, units=2, threshold=1, refill_time="10:00"))
    base = "/api/v1/medicines"
    assert owner.post(base, json=dict(data, times=["08:00"]*2)).status_code == 422
    med = owner.post(base, json=data).json()["id"]
    path = f"{base}/{med}"
    def current():
        return owner.get("/api/v1/home").json()["medicines"][0]
    day = owner.get("/api/v1/home").json()["today"]
    body = dict(day=day, taken=True)
    assert owner.put(path, json=body).status_code == 409
    for _ in range(2):
        owner.put(path, json=dict(body, time="08:00")).raise_for_status()
    saved = current()
    assert saved["inventory"]["stock"] == 1 and saved["logged"] == ["08:00"] and not saved["days"]
    assert owner.patch(path, json=dict(data, expected_stock=3)).status_code == 409
    owner.put(path, json=dict(body, time="19:00")).raise_for_status()
    assert current()["streak"] == 1 and current()["inventory"]["stock"] == 0
    refill = dict(amount=8, expected_stock=0)
    assert other.post(path+"/refill", json=refill).status_code == 404
    owner.post(path+"/refill", json=refill).raise_for_status()
    assert owner.post(path+"/refill", json=refill).status_code == 409
    for _ in range(2):
        owner.put(path, json=dict(day=day, taken=False, time="19:00")).raise_for_status()
    assert current()["inventory"]["stock"] == 9 and current()["streak"] == 0


@pytest.mark.parametrize("logged,stock,expected", [(False, 2, ["both"]), (True, 3, ["refill"]), (True, 10, [])])
def test_daily_refill_and_dose_push(accounts, device, monkeypatch, logged, stock, expected):
    from app.services import push
    owner, _ = accounts
    owner.put("/api/v1/push/device", json=device).raise_for_status()
    from app.services.reminder_timezone import profile_zone, next_instant
    zone = profile_zone({})
    now = push.datetime.now(zone).replace(second=0, microsecond=0)
    minute = now.strftime("%H:%M")
    times = sorted({minute, "08:15" if minute != "08:15" else "09:00"})
    data = dict(name="Sample", time=times[0], times=times, note="",
                inventory=dict(stock=stock, units=1, threshold=2, refill_time=minute))
    mid = owner.post("/api/v1/medicines", json=data).json()["id"]
    assert push.times(after=now.timestamp()-1) == sorted(next_instant(now.timestamp()-1, t, zone) for t in times)
    if logged:
        owner.put(f"/api/v1/medicines/{mid}", json=dict(day=str(now.date()), taken=True, time=minute)).raise_for_status()
    sent = []
    monkeypatch.setattr(push, "deliver", lambda sub, message="check-in": sent.append(message) or 201)
    for _ in range(2):
        assert push.dispatch(int(now.timestamp()))["active"]
    assert sent == expected


def test_timezone_reschedule_keeps_old_checkins_and_targets_current_zone(accounts, device, monkeypatch):
    from datetime import datetime, timezone
    from app.services import push

    owner, other = accounts
    assert owner.get("/api/v1/home").json()["reminder_timezone"] == "Asia/Kolkata"
    owner.put("/api/v1/push/device", json=device).raise_for_status()
    medicine = owner.post("/api/v1/medicines", json={"name": "Sample", "time": "08:00", "note": ""}).json()["id"]
    existing_day = owner.get("/api/v1/home").json()["today"]
    owner.put(f"/api/v1/medicines/{medicine}", json={"day": existing_day, "taken": True}).raise_for_status()
    assert owner.put("/api/v1/profile/reminder-timezone", json={"reminder_timezone": "../invalid"}).status_code == 422
    owner.put("/api/v1/profile/reminder-timezone", json={"reminder_timezone": "America/New_York"}).raise_for_status()
    assert owner.get("/api/v1/home").json()["medicines"][0]["days"] == [existing_day]
    assert other.get("/api/v1/home").json()["reminder_timezone"] == "Asia/Kolkata"

    sent = []
    monkeypatch.setattr(push, "deliver", lambda sub: sent.append(sub) or 201)
    old, new = [int(datetime(2026, 3, 8, hour, minute, tzinfo=timezone.utc).timestamp())
                for hour, minute in [(2, 30), (12, 0)]]
    for instant, expected in [(old, 0), (new, 1), (new, 0)]:
        monkeypatch.setattr(push, "time", lambda: instant)
        assert push.dispatch(instant)["sent"] == expected
    assert len(sent) == 1


def test_api_crashes_log_safe_route_and_return_reference(accounts, caplog, monkeypatch):
    from app.controllers import account

    owner, _ = accounts

    def crash(_owner):
        raise RuntimeError("Private report content")

    monkeypatch.setattr(account, "account_snapshot", crash)
    res = owner.get("/api/v1/home?private=do-not-log")
    assert res.status_code == 500
    assert res.headers["Cache-Control"] == "no-store"
    reference = res.headers["X-Error-Reference"]
    assert res.json()["reference"] == reference
    assert reference in caplog.text
    assert "pulsequire.api.failure" in caplog.text
    assert "/api/v1/home" in caplog.text
    assert "Private report content" not in caplog.text
    assert "do-not-log" not in caplog.text


def test_failed_push_logs_only_delivery_status(accounts, device, monkeypatch, caplog):
    from app.services import push
    from app.services.reminder_timezone import profile_zone

    owner, _ = accounts
    owner.put("/api/v1/push/device", json=device).raise_for_status()
    now = push.datetime.now(profile_zone({})).replace(second=0, microsecond=0)
    owner.post("/api/v1/medicines", json={
        "name": "Private medicine", "time": now.strftime("%H:%M"), "note": "",
    }).raise_for_status()
    monkeypatch.setattr(push, "deliver", lambda _sub: 503)
    result = owner.post("/api/v1/push/dispatch", json={"instant": int(now.timestamp())},
                        headers={"Authorization": "Bearer test-only"})
    assert result.status_code == 503
    assert "pulsequire.notification.failure" in caplog.text
    assert "push_provider" in caplog.text
    assert "Private medicine" not in caplog.text
    assert device["endpoint"] not in caplog.text
