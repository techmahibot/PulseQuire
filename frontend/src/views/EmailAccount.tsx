import { useEffect, useRef, useState } from "react";
import { request, RequestError } from "./client";

type Link = { kind: "verify-email" | "reset-email"; token: string };

export function useEmailLink() {
  const [link, setLink] = useState<Link>();
  useEffect(() => {
    let active = true;
    function readFragment() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const kind = params.has("verify-email") ? "verify-email" : "reset-email";
      const token = params.get(kind);
      if (token === null) return;
      // Fragments stay out of HTTP requests. Remove the token from browser history after reading it.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      queueMicrotask(() => {
        if (active) setLink({ kind, token });
      });
    }
    queueMicrotask(() => { if (active) readFragment(); });
    window.addEventListener("hashchange", readFragment);
    return () => {
      active = false;
      window.removeEventListener("hashchange", readFragment);
    };
  }, []);
  return [link, () => setLink(undefined)] as const;
}

export function EmailLinkAction({ link, close, onReset }: {
  link: Link; close: () => void; onReset: () => void;
}) {
  const verify = link.kind === "verify-email";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [done, setDone] = useState(false);
  return <main className="panel stack left emailAction">
    <h1>{verify ? "Verify your email" : "Choose a new password"}</h1>
    {alreadyVerified ? <>
      <p role="status">This link is inactive. The account currently signed in on this browser already has a verified email.</p>
      <button className="primary" onClick={() => window.location.reload()}>Continue to PulseQuire</button>
    </> : done ? <>
      <p role="status">{verify ? "Email verified." : "Password updated. Sign in with your new password."}</p>
      <button className="primary" onClick={() => window.location.reload()}>Continue to PulseQuire</button>
    </> : <form className="stack" onSubmit={async event => {
      event.preventDefault();
      if (submitting.current) return;
      if (!/^[A-Za-z0-9_-]{43}$/.test(link.token)) {
        setError("This link is incomplete. Open the full link in your latest email or request a new one.");
        return;
      }
      submitting.current = true;
      const data = new FormData(event.currentTarget);
      setBusy(true);
      setError("");
      try {
        if (verify) {
          await request("email/verification/confirm", { token: link.token });
        } else {
          await request("email/recovery/confirm", { token: link.token, password: data.get("password") });
          onReset();
        }
        setDone(true);
      } catch (cause) {
        if (verify && cause instanceof RequestError && cause.status === 400) {
          // The link may belong to a different account. Only describe the current session.
          const account = await request<{ email_verified: boolean }>("home").catch(() => null);
          if (account?.email_verified) {
            setAlreadyVerified(true);
            return;
          }
        }
        submitting.current = false;
        setError((cause as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      {verify ? <p>Confirm that you want to verify the address that received this link.</p> :
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{verify ? "Confirm email" : "Save new password"}</button>
      <button type="button" disabled={busy} onClick={close}>Back to PulseQuire</button>
    </form>}
  </main>;
}

export function EmailVerification({ verified, available }: { verified: boolean; available: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  return <section className="stack panel" aria-labelledby="email-verification">
    <h2 id="email-verification">Email verification</h2>
    {verified ? <p>Email verified</p> : <>
      <p>Verify your email to use email recovery and family sharing.</p>
      {available ? <button className="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await request("email/verification/request", {});
          setNotice("Check your inbox for the verification link. You can request another link after 90 seconds.");
        } catch (cause) {
          setError((cause as Error).message);
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Requesting link…" : "Send verification link"}</button> : <p>Email delivery is currently unavailable.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </>}
  </section>;
}
