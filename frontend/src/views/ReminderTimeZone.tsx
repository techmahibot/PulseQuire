import { Globe2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { Save } from "./client";

export function deviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function zoneLabel(zone: string) {
  return zone.replaceAll("_", " ");
}

export function ReminderTimeZone({ zone, save }: { zone: string; save: Save }) {
  const [detected, setDetected] = useState("");
  useEffect(() => {
    const detect = () => setDetected(deviceTimeZone());
    detect();
    window.addEventListener("focus", detect);
    return () => window.removeEventListener("focus", detect);
  }, []);
  // Intl may use an older alias, such as Calcutta, for a valid zone.
  function canonical(value: string) {
    try {
      return new Intl.DateTimeFormat("en", {timeZone: value}).resolvedOptions().timeZone;
    } catch {
      return value;
    }
  }
  return <section className="medBox stack" aria-label="Reminder time zone">
    <div className="medHeading">
      <strong className="medTime"><Globe2 size={18}/>Reminder time zone</strong>
      <strong>{zoneLabel(zone)}</strong>
    </div>
    {detected && canonical(detected) !== canonical(zone) &&
      <div className="stack">
        <p>Your device uses {zoneLabel(detected)}. Switching keeps your scheduled clock times and saved check-ins. Future reminders follow the new time zone on all devices.</p>
        <button type="button" className="primary" onClick={() =>
          save("profile/reminder-timezone", { reminder_timezone: detected }, "PUT")}>
          Use {zoneLabel(detected)}
        </button>
      </div>}
  </section>;
}
