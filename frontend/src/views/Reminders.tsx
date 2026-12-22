import { useEffect, useState } from "react";
import { Bell, BellRing, X } from "lucide-react";
import { request, type Account, type Medicine } from "./client";

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function ReminderSettings({id}: {id: number}) {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      if (!("PushManager" in window) || !("serviceWorker" in navigator) || !("Notification" in window)) {
        if (active) setMessage("On iPhone or iPad, install PulseQuire and open it from the Home Screen. Otherwise try a supported browser or Add to calendar.");
        return;
      }
      if (Notification.permission !== "granted") {
        if (active) setEnabled(false);
        return;
      }
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const sub = await registration?.pushManager.getSubscription();
        const status = sub && await request<{enabled:boolean}>("push/status",sub.toJSON());
        if (active) setEnabled(!!status?.enabled);
      } catch {
        if (active) setMessage("Couldn’t check this device. Reconnect and try again.");
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus",refresh); };
  }, [id]);

  const [testing, setTesting] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(false), 60000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function testDevice() {
    setTesting(true);
    setMessage("");
    try {
      const worker = await navigator.serviceWorker.getRegistration("/");
      const sub = await worker?.pushManager.getSubscription();
      if (!sub || Notification.permission !== "granted") {
        setEnabled(false);
        setMessage("Allow notifications and turn reminders on again to test this device.");
        return;
      }
      await request("push/test", sub.toJSON());
      setCooldown(true);
      setMessage("Lock your phone now. Look for “PulseQuire test” in about 30 seconds. You can retry after one minute.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function toggle() {
    setPending(true);
    try {
      if (!("Notification" in window && "serviceWorker" in navigator && "PushManager" in window)) {
        setMessage("Web Push isn’t available here. On iPhone or iPad open the installed app. You can also use Add to calendar.");
        return;
      }
      if (!enabled && await Notification.requestPermission() !== "granted") {
        setMessage("Allow notifications in your device’s site settings, or use Add to calendar.");
        return;
      }
      await navigator.serviceWorker.register("/medicine-worker.js");
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (enabled) {
        if (existing) {
          await request("push/device", existing.toJSON(), "DELETE");
          await existing.unsubscribe();
        }
        setEnabled(false);
        setMessage("Background reminders are off on this device.");
        return;
      }
      const {key} = await request<{key:string}>("push/key");
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly:true, applicationServerKey:key,
      });
      await request("push/device", subscription.toJSON(), "PUT");
      setEnabled(true);
      setMessage("Connected. Scheduled reminders can arrive when PulseQuire is closed.");
    } catch (error) {
      setMessage(error instanceof DOMException ? "Couldn’t register this browser for push. Check notification settings or use Add to calendar." : (error as Error).message);
    } finally { setPending(false); }
  }

  return <section className="reminderSettings">
    <Bell size={21}/><div><strong>Background reminders</strong>
      <p>Get a private alert on this device, even when the app is closed. Reminders stay on after sign-out until you turn them off.</p>
      {message && <p role="status">{message}</p>}
    </div>
    <button role="switch" aria-checked={enabled} aria-label="Background reminders" disabled={pending || testing} onClick={toggle}>
      {pending ? "Checking…" : enabled ? "On" : "Off"}<span/>
    </button>
    {enabled && <div className="lockCheck">
      <button type="button" className="primary" disabled={pending || testing || cooldown} onClick={testDevice}>
        {testing ? "Scheduling…" : cooldown ? "Test scheduled" : "Test lock screen"}
      </button>
      <p>Send one private alert to this device in 30 seconds. Your schedule and streak stay the same.</p>
      <details><summary>Didn’t see the alert?</summary>
        <p>On iPhone, open PulseQuire from the Home Screen. Check Settings → Notifications → PulseQuire → Lock Screen.</p>
        <p>On Android, check Chrome’s site permissions and allow lock screen notifications in Settings. Check Focus or Do Not Disturb on either phone.</p>
      </details>
    </div>}
  </section>;
}

export function ReminderBanner({user, open}: {user:Account; open:()=>void}) {
  const [minute, setMinute] = useState("");
  const [dismissed, dismiss] = useState("");
  const due = user.medicines.some(m => m.times.includes(minute) && !m.logged.includes(minute));
  const refill = user.medicines.some(({inventory:i}) => i && i.stock <= i.threshold && i.refill_time === minute);
  const slot = user.today + "/" + minute;
  useEffect(() => {
    function tick() {
      const now = new Date();
      setMinute(now.toLocaleDateString("sv-SE", {timeZone:"Asia/Kolkata"}) === user.today ? clock.format(now) : "");
    }
    tick();
    const timer = window.setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", tick); };
  }, [user.today]);

  if ((!due && !refill) || dismissed === slot) return null;
  return <div className="medicineNotice" role="status"><BellRing size={20}/>
    <strong>{minute} IST · {refill ? (due ? "Check-in and refill" : "Refill reminder") : "Medicine check-in"}</strong>
    <button onClick={open}>View schedule</button>
    <button aria-label="Dismiss reminder" onClick={() => dismiss(slot)}><X size={16}/></button>
  </div>;
}

export function downloadReminder(medicine: Medicine, today: string) {
  const now = new Date();
  const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0,15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PulseQuire//Daily reminder//EN",
    ...medicine.times.flatMap(time => {
      const start = new Date(today + "T" + time + ":00+05:30");
      if (start <= now || medicine.logged.includes(time)) start.setUTCDate(start.getUTCDate() + 1);
      return [
        "BEGIN:VEVENT", "UID:" + crypto.randomUUID() + "@pulsequire", "DTSTAMP:" + utc(now),
        "DTSTART:" + utc(start), "DURATION:PT5M", "RRULE:FREQ=DAILY", "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
        "SUMMARY:PulseQuire check-in", "BEGIN:VALARM", "TRIGGER:PT0S", "ACTION:DISPLAY",
        "DESCRIPTION:Review your PulseQuire schedule", "END:VALARM", "END:VEVENT",
      ];
    }), "END:VCALENDAR", "",
  ];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], {type:"text/calendar;charset=utf-8"}));
  link.download = "pulsequire-daily.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
