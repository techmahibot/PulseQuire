import { useState } from "react";
import { CircleCheck, CircleHelp, ArrowUpDown } from "lucide-react";
import type { Row, RangeStatus } from "./client";

const groups = [
  { id: "outside", label: "Outside range", icon: ArrowUpDown },
  { id: "unknown", label: "Check details", icon: CircleHelp },
  { id: "within", label: "Within range", icon: CircleCheck },
] as const;
const labels = { above: "↑ Above", below: "↓ Below", unknown: "Check range", within: "Within range" };

function groupFor(status: RangeStatus = "unknown") {
  return status === "above" || status === "below" ? "outside" : status;
}

export function ReportSummary({ rows }: { rows: Row[] }) {
  const [selected, setSelected] = useState<string>();
  if (!rows.length) return <p>No measurements found. Check the source text for results.</p>;
  const counts = groups.map(group => ({
    ...group, count: rows.filter(row => groupFor(row.status) === group.id).length,
  }));
  const active = counts.find(group => group.id === selected && group.count);
  const outside = counts[0].count;
  const unknown = counts[1].count;
  const headline = outside
    ? outside + (outside === 1 ? " result falls" : " results fall") + " outside the lab’s range"
    : unknown ? "Some results need a range check" : "All readings fall within the printed ranges";

  return <div className="resultDigest">
    <h2>{headline}</h2>
    <p>{outside ? "Review these with your clinician. The range alone can’t tell you how urgent a result is."
      : unknown ? "Check missing or unclear ranges against the original PDF." : "These comparisons use the lab’s own reference ranges."}</p>
    <div className="digestCounts" role="group" aria-label="Filter readings by range">
      {counts.map(({id, label, count, icon: Icon}) =>
        <button type="button" key={id} data-tone={id} disabled={!count} aria-pressed={active?.id === id}
          onClick={() => setSelected(active?.id === id ? undefined : id)}>
          <Icon size={20} aria-hidden="true"/><strong>{count}</strong><span>{label}</span>
        </button>)}
    </div>
    <div className="digestHead">
      <strong aria-live="polite">{active ? active.label : "All readings"} ({active?.count ?? rows.length})</strong>
      {active && <button type="button" onClick={() => setSelected(undefined)}>Show all</button>}
    </div>
    <ul>
      {counts.filter(group => !active || active.id === group.id).map(group =>
        rows.map((row, index) => groupFor(row.status) === group.id &&
          <li key={index}>
            <div><strong>{row.name || "Untitled reading"}</strong>
              <small>Lab range {row.reference || "unavailable"} · Page {row.page}</small>
            </div>
            <b>{row.value || "—"} {row.unit}</b>
            <span data-tone={row.status === "below" ? "below" : group.id}>{labels[row.status ?? "unknown"]}</span>
          </li>))}
    </ul>
  </div>;
}
