import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Minus } from "lucide-react";
import type { Medicine } from "./client";

function format(day:string, options:Intl.DateTimeFormatOptions) {
  return new Date(day).toLocaleDateString("en-GB", {...options, timeZone:"UTC"});
}

export function MedicineCalendar({ medicines, today }: { medicines:Medicine[]; today:string }) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState(today);
  const match = medicines.find(m => String(m.id) === filter);
  const list = match ? [match] : medicines;
  const first = selected.slice(0,7) + "-01";
  const month = new Date(first);
  const offset = (month.getUTCDay() + 6) % 7;
  function dayAt(index:number) {
    const day = new Date(first);
    day.setUTCDate(index);
    return day.toISOString().slice(0,10);
  }
  const earliest = list.map(m => m.started || m.days[0] || today).sort()[0];
  const count = new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
  const scheduled = (day:string) => list.filter(m => !m.started || m.started <= day);
  const visible = scheduled(selected);
  return <section className="medBox medCalendar" id="medicine-calendar" tabIndex={-1} aria-label="Check-in calendar">
    <h2>Check-in calendar</h2>
    <select aria-label="Filter calendar by medicine" value={match ? filter : ""} onChange={e => {setFilter(e.target.value); setSelected(today);}}>
      <option value="">All medicines</option>
      {medicines.map(m => <option key={m.id} value={m.id}>{m.name} · {m.times.join(", ")}</option>)}
    </select>
    <div className="monthNav">
      <button aria-label="Previous month" disabled={first <= earliest} onClick={() => setSelected(dayAt(0))}><ChevronLeft size={19}/></button>
      <strong aria-live="polite">{format(first,{month:"long",year:"numeric"})}</strong>
      <button aria-label="Next month" disabled={dayAt(count+1)>today} onClick={() => setSelected(dayAt(count+1))}><ChevronRight size={19}/></button>
      <button onClick={() => setSelected(today)}>Today</button>
    </div>
    <div className="medGrid">
      {["Mo","Tu","We","Th","Fr","Sa","Su"].map(d => <small key={d}>{d}</small>)}
      {Array.from({length:count},(_,i) => {
        const day = dayAt(i+1);
        const active = scheduled(day);
        const logged = active.filter(m => m.days.includes(day)).length;
        const partial = active.some(m=>m.checks[day]?.logged.length);
        const state = day > today || !active.length ? "" : logged === active.length ? "full" : logged || partial ? "some" : "none";
        return <button key={day} style={i ? undefined : {gridColumnStart:offset+1}}
          aria-label={format(day,{dateStyle:"long"}) + (state ? ", " + logged + " of " + active.length + " medicines complete" : "")}
          aria-pressed={day === selected} aria-current={day === today ? "date" : undefined}
          disabled={!state} data-log={state} onClick={() => setSelected(day)}>{i+1}</button>;
      })}
    </div>
    <div className="medLegend"><span data-log="full">All logged</span><span data-log="some">Some</span><span data-log="none">No logs</span></div>
    <div className="medDay" aria-live="polite">
      <strong>{format(selected,{dateStyle:"long"})}</strong>
      {visible.length ? visible.map(m => {
        const logged = m.days.includes(selected);
        const entry = m.checks[selected];
        const times = entry?.times ?? (selected===today ? m.times : []);
        return <div key={m.id}><span>{m.name}</span>
          <small>{logged ? <Check size={15}/> : <Minus size={15}/>}{times.length ? times.map(t=>t+(entry?.logged.includes(t) || logged ? " ✓" : " —")).join(" · ") : logged ? "Logged" : "No log"}</small></div>;
      }) : <p>No scheduled medicines on this date.</p>}
    </div>
  </section>;
}
