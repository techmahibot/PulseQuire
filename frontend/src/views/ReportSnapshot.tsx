import "../app/snapshot.css";
import { useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import samples from "./sampleReports.json";
import type { Account, RangeStatus, Row } from "./client";

const groups = [
  ["above", "Above range", "#ffab8c"],
  ["below", "Below range", "#99ccff"],
  ["within", "Within range", "#7de4b4"],
  ["unknown", "Unassessed", "#c1caca"],
] as const;

export function ReportSnapshot({ user, selected, setSelected, openReport, openSamples }: {
  selected?: number; setSelected: (id: number) => void;
  user: Account; openReport: (id: number) => void; openSamples: () => void;
}) {
  const [filter, setFilter] = useState<RangeStatus>();
  const saved = user.reports.find(r => r.id === selected) ?? user.reports[0];
  const report = saved ?? samples[0];
  const rows = report.rows as Row[];
  let end = 0;
  const segments = [];
  for (const [key, label, color] of groups) {
    const readings = rows.filter(row => (row.status ?? "unknown") === key);
    const start = end;
    end += 100 * readings.length / (rows.length || 1);
    segments.push({ key, label, readings, color, arc: color + " " + start + "% " + end + "%" });
  }
  const active = segments.find(group => group.key === filter);
  const person = (id?: number | null) => id ? user.family.find(member => member.id === id)?.name ?? "Family" : "Me";
  return <section className="snapshot">
    <div className="snapTop">
      <span>{!saved ? "Fictional sample" : (saved === user.reports[0] ? "Latest report" : "Saved report") + " · " + person(saved.family_id)}</span>
      {user.reports.length > 1 && <label>Switch report <ChevronDown size={15}/>
        <select aria-label="Switch report" value={saved.id} onChange={event => {
          setSelected(Number(event.target.value)); setFilter(undefined);
        }}>{user.reports.map(r => <option key={r.id} value={r.id}>{r.date} · {r.title} · {person(r.family_id)}</option>)}</select>
      </label>}
    </div>
    <h2>{report.title}</h2>
    <small>{saved ? new Date(saved.date).toLocaleDateString("en-GB", {dateStyle:"long", timeZone:"UTC"}) : "Your first saved report will appear here."}</small>
    {rows.length ? <div className="snapBody">
      <div className="snapRing" style={{background: "conic-gradient(" + segments.map(s => s.arc).join(",") + ")"}}>
        <div><strong>{rows.length}</strong>{rows.length === 1 ? "reading" : "readings"}</div>
      </div>
      <div>{segments.map(({ key, label, readings, color }) => <button key={key} disabled={!readings.length}
        aria-expanded={filter === key} onClick={() => setFilter(filter === key ? undefined : key)}>
        <i style={{background:color}}/>{label}<b>{readings.length}</b><ChevronDown size={15}/>
      </button>)}</div>
    </div> : <p>No reviewed measurements in this report.</p>}
    {active && <div className="snapValues" aria-live="polite">
      {active.readings.map(row => <div key={row.name}><strong>{row.name}</strong>
        <span>{row.value} {row.unit}</span><small>Range {row.reference || "unavailable"}</small></div>)}
    </div>}
    <button className="snapOpen" onClick={() => saved ? openReport(saved.id) : openSamples()}>
      {saved ? "Open report summary" : "Try a sample report"}<ArrowUpRight size={18}/>
    </button>
  </section>;
}
