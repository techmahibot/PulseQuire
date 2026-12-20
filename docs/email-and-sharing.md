# Email verification, password reset and family sharing

## Connect a Gmail sender

1. Enable the Gmail API in a Google Cloud project. Set up **Google Auth Platform** and create a **Desktop app** OAuth client. If the app is in **Testing**, add the sender’s Gmail address as a test user.
2. Download the Desktop client JSON to a private folder outside this repository. Keep the file on your machine.
3. From the PulseQuire repository, run the connection script with the downloaded file, the Gmail address that should send PulseQuire emails, and the staging directory linked to the `medibridge` Vercel project.

```sh
python3 scripts/connect-gmail.py \
  --client /path/to/downloaded-desktop-client.json \
  --sender sender@gmail.com \
  --linked-dir /path/to/vercel-linked-staging-directory
```

The script opens Google’s consent page, checks that the signed-in Google account matches the sender you entered, and sends the OAuth credentials directly to Vercel as production secrets. It requests the Gmail send scope and the account’s basic email identity. It leaves the refresh token out of terminal output and project files. [Google’s desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app) · [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)

| Production variable | Purpose |
| --- | --- |
| `GMAIL_OAUTH_CLIENT_ID` | Desktop OAuth client ID |
| `GMAIL_OAUTH_CLIENT_SECRET` | Desktop OAuth client secret |
| `GMAIL_OAUTH_REFRESH_TOKEN` | Authorizes the backend to obtain new access tokens |
| `MEDIBRIDGE_EMAIL_FROM` | The authorized Gmail address |
| `MEDIBRIDGE_WEB_ORIGIN` | The exact public origin used in email links, currently `https://pulsequire.vercel.app` |

Redeploy after saving the production variables. The public options endpoint at `/api/v1/auth/options` reports whether email is configured. Test actual delivery separately. **Profile → Email verification → Send verification link** sends a link to the account. **Forgot password?** can email a reset link to a verified address. Requests for unknown or unverified addresses display the same confirmation.

Verification links expire after 24 hours and reset links after 30 minutes. Both are single-use. The link token is stored as a digest and kept in the URL fragment. A password reset expires existing sessions and invalidates the saved recovery code. Account owners can use their one-time profile recovery code when email delivery is unavailable.

External Google OAuth apps in **Testing** receive Gmail refresh tokens that expire after seven days. If the token expires or is revoked, run the connection command again with `--replace`, then redeploy. For a continuing deployment, configure the appropriate Google Auth Platform publishing status for the sender setup. [Google refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)

## Share a family profile

Both people first verify their own PulseQuire email addresses. The owner selects a family profile under **Profile → Family sharing**, enters the other person's verified email, and confirms permission to share current and future reviewed report readings for that profile.

The recipient opens **Profile → Family sharing → Shared with you**. The view includes reviewed readings, printed reference ranges and source page numbers. Personal reports, other profiles, original PDF text, and medicine logs stay outside the share. The recipient has view-only access. The owner can revoke it and the recipient can leave the share. Account or profile deletion removes the corresponding grants.

Use fictional reports in the public portfolio demo.
