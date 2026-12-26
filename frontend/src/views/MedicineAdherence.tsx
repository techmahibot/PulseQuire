import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { adherence, nextPeriod, periodStart, shiftDay, type AdherencePeriod } from "./adherence";
import type { Medicine } from "./client";
import "../app/adherence.css";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const longDate = new Intl.DateTimeFormat("en", {dateStyle: "full", timeZone: "UTC"});
const monthName = new Intl.DateTimeFormat("en", {month: "long", year: "numeric", timeZone: "UTC"});
const shortDate = new Intl.DateTimeFormat("en", {month: "short", day: "numeric", timeZone: "UTC"});

function doseLabel(logged: number, scheduled: number) {
  return `${logged} of ${scheduled} ${scheduled === 1 ? "dose" : "doses"} logged`;
}

export function MedicineAdherence({medicines, today}: {medicines: Medicine[]; today: string}) {
  const [period, setPeriod] = useState<AdherencePeriod>("week");
  const [anchor, setAnchor] = useState(today);
  const [filter, setFilter] = useState("");
  const matching = medicines.find(medicine => String(medicine.id) === filter);
  const visible = matching ? [matching] : medicines;
  const first = [today, ...visible.flatMap(medicine =>
    [medicine.started, ...medicine.days, ...Object.keys(medicine.checks)].filter(Boolean))].sort()[0];
  const earliest = periodStart(first, period);
  const current = periodStart(today, period);
  const start = [earliest, periodStart(anchor, period), current].sort()[1];
  const end = nextPeriod(start, period, 1);
  const {dates, scheduled, logged, unknown} = adherence(visible, today, start, end);
  const selection = dates.find(date => date.day === anchor) ?? dates.at(-1);
  const range = period === "month" ? monthName.format(new Date(start)) : shortDate.formatRange(new Date(start), new Date(shiftDay(end, -1)));
  const offset = (new Date(start).getUTCDay() + 6) % 7;

  return <section className="medBox adherence" id="medicine-adherence" tabIndex={-1} aria-labelledby="adherence-title">
    <div className="medHeading">
      <h2 id="adherence-title">Medicine adherence</h2>
      <div className="adherencePeriod" role="group" aria-label="Chart period">
        <button type="button" aria-pressed={period === "week"} onClick={() => setPeriod("week")}>Weekly</button>
        <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>Monthly</button>
      </div>
    </div>
    <div className="adherenceControls">
      <label>Medicine
        <select value={matching ? filter : ""} onChange={event => {setFilter(event.target.value); setAnchor(today);}}>
          <option value="">All medicines</option>
          {medicines.map(medicine => <option key={medicine.id} value={medicine.id}>{medicine.name}</option>)}
        </select>
      </label>
      <div className="adherenceDate">
        <button type="button" aria-label={`Previous ${period}`} disabled={start <= earliest}
          onClick={() => setAnchor(nextPeriod(start, period, -1))}><ChevronLeft size={20}/></button>
        <strong aria-live="polite">{range}</strong>
        <button type="button" aria-label={`Next ${period}`} disabled={start >= current}
          onClick={() => setAnchor(nextPeriod(start, period, 1))}><ChevronRight size={20}/></button>
        <button type="button" onClick={() => setAnchor(today)}>Today</button>
      </div>
    </div>
    <div className="adherenceRate" role="status">
      <strong>{scheduled ? `${Math.round(logged / scheduled * 100)}%` : "—"}</strong>
      <div><b>{scheduled ? doseLabel(logged, scheduled) : "No completed days with a known schedule"}</b>
        <p>Rate includes completed days with recorded schedules. Today stays visible in the chart.</p>
      </div>
    </div>
    {unknown && <p>Some older check-ins lack dose counts. Those entries are excluded from the rate.</p>}

    <div className="adherenceChart" role="group" aria-label={`Daily dose chart, ${range}`}>
      {weekdays.map(day => <span className="adherenceWeekday" key={day} aria-hidden="true">{day}</span>)}
      {dates.map((date, index) => {
        const label = date.scheduled ? doseLabel(date.logged, date.scheduled) : date.unknown ? "Dose count unknown" : "No scheduled doses";
        return <button type="button" key={date.day} style={index === 0 ? {gridColumnStart: offset + 1} : undefined}
          aria-label={`${longDate.format(new Date(date.day))}, ${label}${date.unknown && date.scheduled ? ", some schedules unknown" : ""}`}
          aria-pressed={selection?.day === date.day} aria-current={date.day === today ? "date" : undefined}
          onClick={() => setAnchor(date.day)}>
          <span>{Number(date.day.slice(-2))}</span>
          <span className="adherenceTrack" data-known={date.scheduled > 0} aria-hidden="true">
            <span style={{width: date.scheduled ? `${date.logged / date.scheduled * 100}%` : "0%"}}/>
          </span>
          <small aria-hidden="true">{date.scheduled ? `${date.logged}/${date.scheduled}` : date.unknown ? "?" : "–"}</small>
        </button>;
      })}
    </div>

    {selection && <div className="adherenceDetail" aria-live="polite">
      <h3>{longDate.format(new Date(selection.day))}{selection.day === today && " · Today"}</h3>
      {selection.details.length ? <ul>{selection.details.map(item => <li key={item.id}>
        <strong>{item.name}</strong>
        <span>{item.scheduled !== null ? doseLabel(item.logged, item.scheduled)
          : item.complete ? "Marked complete · Dose count unavailable" : "Schedule unavailable"}</span>
      </li>)}</ul> : <p>No medicines were scheduled on this date.</p>}
    </div>}
  </section>;
}
