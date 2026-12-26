import type { Medicine } from "./client";

export type AdherencePeriod = "week" | "month";

export function shiftDay(day: string, amount: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function periodStart(day: string, period: AdherencePeriod) {
  if (period === "month") return day.slice(0, 7) + "-01";
  return shiftDay(day, -((new Date(day).getUTCDay() + 6) % 7));
}

export function nextPeriod(start: string, period: AdherencePeriod, offset: number) {
  if (period === "week") return shiftDay(start, offset * 7);
  const date = new Date(start);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function adherence(medicines: Medicine[], today: string, start: string, end: string) {
  const history = medicines.map(medicine => ({
    medicine,
    days: new Set(medicine.days),
    schedules: Object.keys(medicine.checks).sort().reverse(),
  }));
  const dates = [];
  for (let day = start; day < end && day <= today; day = shiftDay(day, 1)) {
    const details = history.flatMap(({medicine, days, schedules}) => {
      const entry = medicine.checks[day];
      const complete = days.has(day);
      const firstSaved = [schedules.at(-1), medicine.days[0]].filter(Boolean).sort()[0];
      const startDay = medicine.started || firstSaved || today;
      if (day < startDay && !entry && !complete && day !== today) return [];
      // Creation and edits save snapshots. Use the last one effective on this date.
      const previous = schedules.find(date => date < day);
      const times = day === today ? medicine.times : entry?.times ?? (previous && medicine.checks[previous].times);
      const logged = day === today ? medicine.logged : entry?.logged ?? [];
      return [{
        id: medicine.id,
        name: medicine.name,
        complete,
        scheduled: times ? times.length : null,
        logged: times ? times.filter(time => logged.includes(time) || complete).length : 0,
      }];
    });
    dates.push({
      day,
      details,
      scheduled: details.reduce((sum, item) => sum + (item.scheduled ?? 0), 0),
      logged: details.reduce((sum, item) => sum + item.logged, 0),
      unknown: details.filter(item => item.scheduled === null).length,
    });
  }
  // Today's doses may still be upcoming. Show today's log counts in the chart only.
  const finished = dates.filter(date => date.day < today);
  const scheduled = finished.reduce((sum, date) => sum + date.scheduled, 0);
  const logged = finished.reduce((sum, date) => sum + date.logged, 0);
  return { dates, scheduled, logged, unknown: finished.some(date => date.unknown > 0) };
}
