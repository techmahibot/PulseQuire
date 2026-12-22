import type { Medicine } from "./client";

type Schedule = Pick<Medicine, "checks" | "days" | "times" | "logged">;

export function calendarProgress(active: Schedule[], day: string, today: string) {
  let logged = 0;
  let total = 0;
  let complete = 0;
  let partial = false;
  let missingSchedule = false;
  for (const medicine of active) {
    const entry = medicine.checks[day];
    const times = entry?.times ?? (day === today ? medicine.times : undefined);
    const done = medicine.days.includes(day);
    if (done) complete++;
    if (!times) missingSchedule = true;
    total += times?.length ?? 0;
    const count = entry?.logged.length ?? (day === today ? medicine.logged.length : 0);
    if (!done && count) partial = true;
    logged += done ? (times?.length ?? 1) : count;
  }
  // Older dates may predate dose-level history. Never apply today's schedule retroactively.
  const label = missingSchedule
    ? `${complete} of ${active.length} medicines complete${partial ? " · Some doses logged" : ""}`
    : `${logged} of ${total} ${total === 1 ? "dose" : "doses"} logged`;
  const state = !active.length || day > today ? "" : complete === active.length ? "full" : logged ? "some" : "none";
  return { state, label };
}
