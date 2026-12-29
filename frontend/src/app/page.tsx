"use client";

import { ThemePicker } from "../views/Theme";
import { Install } from "../views/Install";
import Link from "next/link";
import { Activity, FileChartColumn, ArrowRight, Eye, EyeOff } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { identify, request, type Account, type Save } from "../views/client";
import ReportUpload from "../views/ReportUpload";
import { EmailLinkAction, useEmailLink } from "../views/EmailAccount";
import { PatientReports } from "../views/Family";
import { Trends } from "../views/Trends";
import { ReportLibrary } from "../views/ReportLibrary";
import { Compare } from "../views/Compare";
import { Food } from "../views/Food";
import { Medicines } from "../views/Medicines";
import { deviceTimeZone } from "../views/ReminderTimeZone";
import { ReminderBanner } from "../views/Reminders";
import { Profile } from "../views/Wellness";

import { Dashboard } from "../views/Dashboard";
import { Workspace, type Screen } from "../views/Workspace";

const tabId = crypto.randomUUID();

function syncTabs() {
  const channel = new BroadcastChannel("medibridge-account");
  channel.postMessage(tabId);
  channel.close();
}

function Brand() {
  return <div className="brand"><Activity aria-hidden="true" />PulseQuire</div>;
}

function Auth({ refresh, emailAvailable }: { refresh: () => Promise<void>; emailAvailable: boolean }) {
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "email-reset">("login");
  const [notice, setNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const signup = mode === "signup";
  const reset = mode === "reset";
  const emailReset = mode === "email-reset";
  function changeMode(next: typeof mode) {
    setError("");
    setNotice("");
    setShowPassword(false);
    setMode(next);
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      if (emailReset) {
        await request("email/recovery/request", { email: fields.email });
        setNotice("If the address belongs to a verified account, a reset link will arrive by email.");
        return;
      }
      if (reset) {
        await request("recovery/reset", { ...fields, code: String(fields.code).trim() });
        changeMode("login");
        setNotice("Password updated. Sign in with your new password.");
        return;
      }
      await request(mode, signup ? { ...fields, reminder_timezone: deviceTimeZone() } : fields);
      syncTabs();
      await refresh();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth">
    <div className="authContext">
      <Brand />
      <p>Keep lab reports and medicine check-ins in one place.</p>
        <Link href="/demo" className="previewLink">
          <FileChartColumn size={22} />
          <span>Explore a sample report<span>No account needed</span></span>
          <ArrowRight size={20}/>
        </Link>
      <small>Use fictional details when exploring PulseQuire.</small>
    </div>
    <main className="authBox">
      <form key={mode} className="stack" onSubmit={submit}>
        <div className="authHeading">
          <h1>{reset || emailReset ? "Reset your password" : signup ? "Create an account" : "Sign in"}</h1>
          <ThemePicker/>
        </div>
        {emailReset && <p>Enter your verified email address to request a reset link.</p>}
        {reset && <p>Enter the recovery code you saved from your profile.</p>}
        {signup && <label>Full name<input name="name" required maxLength={80} autoComplete="name" placeholder="Your name" /></label>}
        <label>Email address<input name="email" required type="email" autoComplete="email" placeholder="you@example.com" /></label>
        {reset && <label>Recovery code<input name="code" required maxLength={80} autoComplete="off" spellCheck={false} /></label>}
        {!emailReset && <label htmlFor="auth-password">{reset ? "New password" : "Password"}
          <span className="passwordBox">
            <input id="auth-password" name="password" type={showPassword ? "text" : "password"} minLength={8} maxLength={128}
              required autoComplete={signup || reset ? "new-password" : "current-password"} />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </span>
        </label>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button className="primary" disabled={busy}>{busy ? "Please wait…" : emailReset ? "Send reset link" : reset ? "Reset password" : signup ? "Create account" : "Sign in"}</button>
        <div className="switch authLinks">
          <button disabled={busy} type="button" onClick={() => changeMode(mode === "login" ? "signup" : "login")}>
            {mode === "login" ? "Sign up" : "Back to sign in"}
          </button>
          {mode === "login" && <button disabled={busy} type="button" onClick={() => changeMode(emailAvailable ? "email-reset" : "reset")}>Forgot password?</button>}
          {emailReset && <button disabled={busy} type="button" onClick={() => changeMode("reset")}>Use recovery code</button>}
          {reset && emailAvailable && <button disabled={busy} type="button" onClick={() => changeMode("email-reset")}>Use email link</button>}
        </div>
        <Install/>
        <Link href="/privacy" style={{ color: "var(--muted)", fontSize: 14 }}>Privacy policy</Link>
      </form>
    </main>
  </div>;
}

export default function Home() {
  const [link, closeLink] = useEmailLink();
  const [emailAvailable, setEmailAvailable] = useState(false);
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [screen, setScreen] = useState<Screen>("Overview");
  const [focusedReport, setFocusedReport] = useState<number>();
  const [focusSamples, setFocusSamples] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  function navigate(name: Screen, reportId?: number) {
    setScreen(name);
    setFocusedReport(reportId);
    setFocusSamples(false);
    setFeedback("");
    setError("");
    window.scrollTo(0, 0);
  }
  async function refresh() {
    const account = await request<Account>("home");
    identify(account.id);
    setUser(account);
  }
  useEffect(() => {
    if (!user || !("serviceWorker" in navigator)) return;
    if (new URLSearchParams(location.search).get("view") === "medicines") {
      history.replaceState(null,"","/");
      queueMicrotask(() => navigate("Medicines"));
    }
    const open = (event: MessageEvent) => {
      if (event.data === "open-medicines") navigate("Medicines");
    };
    navigator.serviceWorker.addEventListener("message",open);
    return () => navigator.serviceWorker.removeEventListener("message",open);
  }, [user]);
  const clear = useCallback(() => {
    identify();
    setUser(null);
    setScreen("Overview");
    setError("");
    setFeedback("");
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    request<{ email_available: boolean }>("auth/options").then(options => setEmailAvailable(options.email_available)).catch(() => {});
    request<Account>("home").then(account => {
      identify(account.id);
      setUser(account);
    }).catch(() => identify()).finally(() => setLoading(false));
    window.addEventListener("signed-out", clear);
    const channel = new BroadcastChannel("medibridge-account");
    channel.onmessage = event => {
      if (event.data !== tabId) window.location.reload();
    };
    return () => {
      channel.close();
      window.removeEventListener("signed-out", clear);
    };
  }, [clear]);

  useEffect(() => {
    if (!user) return;
    const check = () => {
      const date = new Date().toLocaleDateString("sv-SE", { timeZone: user.reminder_timezone });
      if (user.today !== date) request<Account>("home").then(setUser).catch(() => setError("Refresh to update today’s date."));
    };
    const timer = setInterval(check, 30000);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [user]);

  // Verification often finishes in another tab. Keep unsaved profile edits intact.
  useEffect(() => {
    if (screen !== "Profile" || !user || user.email_verified || link) return;
    let active = true;
    const check = async () => {
      try {
        const account = await request<Pick<Account, "id" | "email_verified">>("home");
        if (active && account.email_verified) {
          setUser(current => current?.id === account.id ? { ...current, email_verified: true } : current);
        }
      } catch {
        // A failed background check should not interrupt editing. Retry on focus.
      }
    };
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.removeEventListener("focus", check);
    };
  }, [screen, user, link]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const save: Save = async (path, data, method, options) => {
    setBusy(true);
    setError("");
    try {
      const result = await request<{id?: number; scheduled?: boolean}>(path, data, method);
      if (path === "logout" || path === "account") { syncTabs(); return clear(); }
      if (path === "reports" && options?.stayOnUpload) {
        // A successful save remains successful even if refreshing the account fails.
        try {
          await refresh();
          setFeedback("Report saved to your library.");
        } catch {
          setFeedback("Report saved. Reload PulseQuire if your library needs an update.");
        }
        return true;
      }
      await refresh();
      if (path === "profile/reminder-timezone") {
        syncTabs();
        setFeedback(result.scheduled === false
          ? "Time zone saved. Background scheduling will retry on its next daily check."
          : "Reminder time zone updated.");
      } else if (path === "reports") {
        navigate("Reports");
        setFocusedReport(result.id);
        setFeedback("Report saved to your library.");
      } else if (path === "medicines" || (method === "PATCH" && path.startsWith("medicines/"))) {
        setFeedback(result.scheduled === false ? "Schedule saved, but alerts couldn’t be scheduled. Retry by saving the schedule again." : "Medicine schedule saved.");
      } else if (path.endsWith("/refill")) {
        setFeedback("Refill added. Stock updated.");
      } else if (path.startsWith("medicines/")) {
        setFeedback("taken" in data && data.taken ? "Medicine check-in saved." : "Medicine check-in undone.");
      }
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      window.scrollTo(0, 0);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (link) return <EmailLinkAction key={link.token} link={link} close={closeLink} onReset={() => { clear(); syncTabs(); }} />;
  if (loading) return <main>Opening PulseQuire…</main>;
  if (!user) return <Auth refresh={refresh} emailAvailable={emailAvailable} />;
  function openReport(id: number) {
    navigate("Reports");
    setFocusedReport(id);
  }
  function openSamples() {
    navigate("Upload");
    setFocusSamples(true);
  }
  return <Workspace user={user} screen={screen} navigate={navigate} openReport={openReport} signOut={() => { void save("logout", {}); }} busy={busy}>
        <ReminderBanner key={user.id} user={user} open={() => navigate("Medicines")}/>
        {error && <p role="alert">{error}</p>}
        {feedback && <div className="appFeedback" role="status"><span>{feedback}</span><button aria-label="Dismiss message" onClick={() => setFeedback("")}>Dismiss</button></div>}
        <fieldset disabled={busy}>
          {screen === "Overview" && <Dashboard user={user} go={navigate} save={save} openReport={openReport} openSamples={openSamples} />}
          {screen === "Upload" && <ReportUpload family={user.family} today={user.today} save={save} focusSamples={focusSamples} onViewReports={() => navigate("Reports")} />}
          {screen === "Reports" && <ReportLibrary key={focusedReport ?? "library"} user={user} save={save}
            upload={() => navigate("Upload")} openSamples={openSamples} focusedReport={focusedReport} />}
          {screen === "Compare" && <PatientReports user={user} initialReport={focusedReport} render={reports => <Compare reports={reports} initialReport={focusedReport} upload={() => navigate("Upload")} />} />}
          {screen === "Trends" && <PatientReports user={user} initialReport={focusedReport} render={reports => <Trends reports={reports} />} />}
          {screen === "Medicines" && <Medicines user={user} save={save}/>}
          {screen === "Food assistant" && <Food />}
          {screen === "Profile" && <Profile user={user} save={save} emailAvailable={emailAvailable} />}
        </fieldset>
        <footer>PulseQuire · Review lab results with a qualified healthcare professional. Not for emergencies.</footer>
  </Workspace>;
}
