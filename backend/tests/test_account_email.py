import base64
from email import policy
from email.parser import BytesParser

import httpx
import pytest


@pytest.fixture
def account_email(tmp_path, monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("MEDIBRIDGE_POSTGRES_URL", raising=False)
    monkeypatch.setenv("MEDIBRIDGE_DATA", str(tmp_path))
    from app.services import account_email

    return account_email


def test_mail_options_require_oauth_sender_and_origin(account_email, monkeypatch):
    monkeypatch.setenv("GMAIL_OAUTH_CLIENT_ID", "test-client")
    monkeypatch.setenv("GMAIL_OAUTH_CLIENT_SECRET", "test-secret")
    monkeypatch.setenv("GMAIL_OAUTH_REFRESH_TOKEN", "test-refresh")
    monkeypatch.setenv("MEDIBRIDGE_EMAIL_FROM", "from@example.invalid")
    monkeypatch.setenv("MEDIBRIDGE_WEB_ORIGIN", "http://public.example.invalid")
    assert account_email.mail_settings() is None
    monkeypatch.setenv("MEDIBRIDGE_WEB_ORIGIN", "https://demo.example.invalid/")
    assert account_email.mail_settings() == account_email.GmailSettings(
        "https://demo.example.invalid", "from@example.invalid", "test-client", "test-secret", "test-refresh",
    )
    monkeypatch.delenv("GMAIL_OAUTH_REFRESH_TOKEN")
    assert account_email.mail_settings() is None


@pytest.mark.parametrize("purpose,lifetime", [
    ("verify-email", "24 hours"),
    ("reset-email", "30 minutes"),
])
def test_gmail_refreshes_access_and_sends_fragment_links(account_email, monkeypatch, purpose, lifetime):
    destination = "recipient@example.invalid"
    calls = []

    def fake_post(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, request=httpx.Request("POST", url), json={"access_token": "test-access"})

    monkeypatch.setattr(account_email.httpx, "post", fake_post)
    settings = account_email.GmailSettings(
        "https://demo.example.invalid", "from@example.invalid", "test-client", "test-secret", "test-refresh",
    )
    # Exercise MIME wrapping with a full-length URL-safe token.
    token = "a_B-" * 10 + "xyz"
    account_email.send_link(settings, destination, purpose, token)
    [(token_url, exchange), (send_url, send)] = calls
    assert token_url == "https://oauth2.googleapis.com/token"
    assert exchange["data"] == {
        "client_id": "test-client", "client_secret": "test-secret",
        "refresh_token": "test-refresh", "grant_type": "refresh_token",
    }
    assert send_url == "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    assert send["headers"]["Authorization"] == "Bearer test-access"
    message = BytesParser(policy=policy.default).parsebytes(base64.urlsafe_b64decode(send["json"]["raw"]))
    assert message["To"].addresses[0].addr_spec == destination
    assert message["From"].addresses[0].addr_spec == settings.sender
    expected = "Verify your PulseQuire email" if purpose == "verify-email" else "Reset your PulseQuire password"
    assert message["Subject"] == expected
    assert f"https://demo.example.invalid/#{purpose}={token}" in message.get_content().splitlines()
    assert lifetime in message.get_content()


def test_gmail_does_not_send_when_the_refresh_token_is_rejected(account_email, monkeypatch):
    urls = []

    def fake_post(url, **_kwargs):
        urls.append(url)
        return httpx.Response(400, request=httpx.Request("POST", url), json={"error": "invalid_grant"})

    monkeypatch.setattr(account_email.httpx, "post", fake_post)
    settings = account_email.GmailSettings("https://demo.example.invalid", "from@example.invalid", "id", "secret", "revoked")
    with pytest.raises(httpx.HTTPStatusError):
        account_email.send_link(settings, "recipient@example.invalid", "verify-email", "test-token")
    assert urls == ["https://oauth2.googleapis.com/token"]
