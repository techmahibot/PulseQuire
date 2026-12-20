"""Authorize a Gmail sender on this computer and store its OAuth config in Vercel."""
import argparse
import base64
import hashlib
import json
import secrets
import subprocess
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
SCOPES = f"openid email {GMAIL_SEND_SCOPE}"


def google_json(url, data=None, headers=None):
    payload = urlencode(data).encode() if data else None
    with urlopen(Request(url, data=payload, headers=headers or {}), timeout=15) as response:
        return json.load(response)


def authorize(client, sender, print_consent_url, reject_expiry=False):
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    callback = {}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass  # Callback URLs contain short-lived credentials.

        def do_GET(self):
            url = urlsplit(self.path)
            fields = parse_qs(url.query)
            returned = fields.get("state", [""])[0]
            if url.path != "/callback" or not secrets.compare_digest(state, returned):
                self.send_error(400, "Invalid authorization response.")
                return
            code = fields.get("code", [""])[0]
            granted_scopes = fields.get("scope", [""])[0].split()
            if not code:
                callback["error"] = "Google authorization was declined."
            elif GMAIL_SEND_SCOPE not in granted_scopes:
                callback["error"] = "Select 'Send email on your behalf' on Google's consent screen and retry."
            else:
                callback["code"] = code
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            message = callback.get("error", "Google approved Gmail sending. Return to PulseQuire setup.")
            self.wfile.write(message.encode())

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        server.timeout = 1
        redirect = f"http://127.0.0.1:{server.server_port}/callback"
        query = urlencode(dict(client_id=client["client_id"], redirect_uri=redirect,
                               response_type="code", scope=SCOPES, access_type="offline",
                               prompt="consent", login_hint=sender, state=state,
                               code_challenge=challenge, code_challenge_method="S256"))
        url = AUTH_URL + "?" + query
        if print_consent_url or not webbrowser.open(url):
            print("Open this Google authorization URL in your browser:\n" + url, flush=True)
        print("Waiting for Google authorization in your browser (up to 10 minutes).", flush=True)
        deadline = time.monotonic() + 600
        while not callback and time.monotonic() < deadline:
            server.handle_request()

    if "code" not in callback:
        raise ValueError(callback.get("error", "Google authorization did not complete before the window expired."))
    token = google_json(TOKEN_URL, dict(
        client_id=client["client_id"], client_secret=client["client_secret"],
        code=callback["code"], code_verifier=verifier, grant_type="authorization_code", redirect_uri=redirect,
    ))
    if GMAIL_SEND_SCOPE not in token.get("scope", "").split():
        raise ValueError("Google did not grant the Gmail send permission.")
    if not token.get("refresh_token"):
        raise ValueError("Google did not issue a refresh token.")
    if reject_expiry and token.get("refresh_token_expires_in") is not None:
        raise ValueError("Google issued a time-limited refresh token. Vercel settings were left unchanged.")
    address = google_json(USERINFO_URL, headers={"Authorization": "Bearer " + token["access_token"]})
    if not address.get("email_verified") or address.get("email", "").casefold() != sender.casefold():
        raise ValueError("The authorized Google account does not match the requested sender.")
    return token["refresh_token"]


def set_production_variables(directory, values, replace):
    for name, value in values.items():
        command = ["npx", "--yes", "vercel", "env", "add", name, "--environment", "production",
                   "--sensitive", "--yes"]
        if replace:
            command.append("--force")
        result = subprocess.run(command, cwd=directory, input=value, text=True, capture_output=True)
        if result.returncode:
            raise ValueError(f"Vercel could not save {name}. Check the project link or rerun with --replace to update existing values.")
        print(f"Saved {name} to Vercel Production.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", type=Path, required=True, help="Path to a downloaded Desktop OAuth client JSON.")
    parser.add_argument("--sender", required=True, help="The Gmail address you're authorizing.")
    parser.add_argument("--linked-dir", type=Path, required=True, help="Directory linked to the existing medibridge Vercel project.")
    parser.add_argument("--replace", action="store_true", help="Replace existing Gmail configuration in Vercel.")
    parser.add_argument("--print-consent-url", action="store_true", help="Print the Google consent URL instead of opening the default browser.")
    parser.add_argument("--reject-expiry", action="store_true",
                        help="Stop before updating Vercel if Google reports an explicit refresh token lifetime.")
    args = parser.parse_args()
    try:
        link = json.loads((args.linked_dir / ".vercel/project.json").read_text())
        if link.get("projectName") != "medibridge":
            raise ValueError("Link the directory to the medibridge Vercel project before continuing.")
        client = json.loads(args.client.read_text()).get("installed")
        if not client or not client.get("client_id") or not client.get("client_secret"):
            raise ValueError("Choose a Desktop app OAuth client JSON from Google Cloud.")
        refresh_token = authorize(client, args.sender, args.print_consent_url, args.reject_expiry)
        set_production_variables(args.linked_dir, {
            "GMAIL_OAUTH_CLIENT_ID": client["client_id"],
            "GMAIL_OAUTH_CLIENT_SECRET": client["client_secret"],
            "GMAIL_OAUTH_REFRESH_TOKEN": refresh_token,
            "MEDIBRIDGE_EMAIL_FROM": args.sender,
        }, args.replace)
    except (OSError, URLError, KeyError, json.JSONDecodeError):
        print("Could not complete Gmail authorization. Check the local files and Google OAuth settings.", file=sys.stderr)
        return 1
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
