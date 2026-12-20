import { useEffect, useState } from "react";
import { Bell, BellRing, X } from "lucide-react";
import type { Account, Medicine } from "./client";

const preference = (id: number) => "mb-alerts-" + id;
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

async function notify(tag: string, test = false) {
  const options = { tag, body: test ? "Test alert received." : "Open MediBridge to review your schedule." };
  if ("serviceWorker" in navigator) {
    await navigator.serviceWorker.register("/medicine-worker.js");
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification("MediBridge check-in", options);
  } else {
    new Notification("MediBridge check-in", options);
  }
}

export function ReminderSettings({id}: {id: number}) {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    function refresh() {
      try {
        setEnabled("Notification" in window && Notification.permission === "granted" && localStorage.getItem(preference(id)) === "on");
      } catch { setEnabled(false); }
    }
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [id]);

  async function toggle() {
    setPending(true);
    try {
      if (enabled) {
        localStorage.removeItem(preference(id));
        setEnabled(false);
        setMessage("Browser reminders are off on this device.");
        return;
      }
      if (!("Notification" in window)) {
        setMessage("This browser doesn’t support alerts. Use Add to calendar instead.");
        return;
      }
      if (await Notification.requestPermission() !== "granted") {
        setMessage("Notifications are off. Allow them in your browser’s site settings or use Add to calendar.");
        return;
      }
      await notify("mb-test", true);
      localStorage.setItem(preference(id), "on");
      setEnabled(true);
      setMessage("Test alert sent. Keep MediBridge open and signed in for daily alerts.");
    } catch {
      setMessage("Couldn’t update alerts. Check site permissions or use Add to calendar.");
    } finally { setPending(false); }
  }

  return <section className="reminderSettings">
    <Bell size={21}/><div><strong>Browser reminders</strong>
      <p>Alerts work while this site is running. For reminders when closed, import each medicine into your calendar.</p>
      {message && <p role="status">{message}</p>}
    </div>
    <button role="switch" aria-checked={enabled} aria-label="Browser reminders" disabled={pending} onClick={toggle}>
      {pending ? "Checking…" : enabled ? "On" : "Off"}<span/>
    </button>
  </section>;
}

export function ReminderBanner({user, open}: {user:Account; open:()=>void}) {
  const [minute, setMinute] = useState("");
  const [dismissed, dismiss] = useState("");
  const due = user.medicines.some(m => m.time === minute && !m.days.includes(user.today));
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

  useEffect(() => {
    if (!due || !("Notification" in window) || Notification.permission !== "granted") return;
    const key = preference(user.id);
    const marker = key + "-last";
    async function send() {
      if (localStorage.getItem(key) !== "on" || localStorage.getItem(marker) === slot) return;
      await notify("mb-check-in-" + slot);
      localStorage.setItem(marker, slot);
    }
    // Serialize checks across tabs. The banner still works without storage or OS permissions.
    const task = navigator.locks ? navigator.locks.request(key, send) : send();
    void task.catch(() => {});
  }, [due, slot, user.id]);

  if (!due || dismissed === slot) return null;
  return <div className="medicineNotice" role="status"><BellRing size={20}/>
    <strong>{minute} IST · Medicine check-in</strong>
    <button onClick={open}>View schedule</button>
    <button aria-label="Dismiss reminder" onClick={() => dismiss(slot)}><X size={16}/></button>
  </div>;
}

export function downloadReminder(medicine: Medicine, today: string) {
  const now = new Date();
  const start = new Date(today + "T" + medicine.time + ":00+05:30");
  if (start <= now || medicine.days.includes(today)) start.setUTCDate(start.getUTCDate() + 1);
  const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0,15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MediBridge//Daily reminder//EN",
    "BEGIN:VEVENT", "UID:" + crypto.randomUUID() + "@medibridge", "DTSTAMP:" + utc(now),
    "DTSTART:" + utc(start), "DURATION:PT5M", "RRULE:FREQ=DAILY", "CLASS:PRIVATE", "TRANSP:TRANSPARENT",
    "SUMMARY:MediBridge check-in", "BEGIN:VALARM", "TRIGGER:PT0S", "ACTION:DISPLAY",
    "DESCRIPTION:Review your MediBridge schedule", "END:VALARM", "END:VEVENT", "END:VCALENDAR", "",
  ];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([lines.join("\r\n")], {type:"text/calendar;charset=utf-8"}));
  link.download = "medibridge-daily.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
