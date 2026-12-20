import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Equal, Search, Upload } from "lucide-react";
import { request, type Report, type RangeStatus } from "./client";
import "../app/compare.css";

type Change = {
  name: string; unit: string; previous: string; current: string;
  change: string; percent: string | null; ranges: string[]; statuses: RangeStatus[];
};
type Comparison = { older: number; newer: number; changes: Change[] };

const date = (report: Report) => new Date(report.date).toLocaleDateString("en-GB", {dateStyle:"medium", timeZone:"UTC"});
const labels = { above: "Above range", below: "Below range", within: "Within range", unknown: "Unassessed" };
const filters = {
  "All tests": () => true,
  "Outside range": (c: Change) => ["above", "below"].includes(c.statuses[1]),
  "Increased": (c: Change) => Number(c.change) > 0,
  "Decreased": (c: Change) => Number(c.change) < 0,
  "Unchanged": (c: Change) => Number(c.change) === 0,
};
type Filter = keyof typeof filters;

function Changes({ changes, older, newer }: { changes: Change[]; older: Report; newer: Report }) {
  const [filter, setFilter] = useState<Filter>("All tests");
  const [search, setSearch] = useState("");
  const visible = changes.filter(c => filters[filter](c) && c.name.toLowerCase().includes(search.trim().toLowerCase()));
  const unmatched = older.rows.length + newer.rows.length - 2 * changes.length;
  if (!changes.length) return <div className="comparePanel" role="status">
    <h2>No matching readings</h2><p>Choose reports with the same test names and units. PulseQuire doesn’t convert between units.</p>
  </div>;
  return <>
    <section className="comparePanel">
      <div className="compareHeading">
        <h2>{changes.length} matched {changes.length === 1 ? "test" : "tests"}</h2>
        <label><Search size={17}/><input type="search" aria-label="Search tests" placeholder="Search tests" value={search} onChange={e => setSearch(e.target.value)}/></label>
      </div>
      <div className="compareFilters" role="group" aria-label="Filter changes">
        {(Object.keys(filters) as Filter[]).map(key => <button key={key} aria-pressed={key === filter}
          onClick={() => setFilter(key)}>{key} <b>{changes.filter(filters[key]).length}</b></button>)}
      </div>
      <p>Outside range uses the later report’s printed limits. {unmatched > 0 && <>{unmatched} unmatched {unmatched === 1 ? "reading was" : "readings were"} excluded.</>}</p>
    </section>
    <div className="visuallyHidden" role="status">{visible.length} matching results</div>
    {!visible.length && <div className="comparePanel">No tests match these filters.
      <button className="dashLink" onClick={() => {setFilter("All tests"); setSearch("");}}>Clear filters</button>
    </div>}
    {visible.map(c => {
      const Icon = Number(c.change) > 0 ? ArrowUpRight : Number(c.change) < 0 ? ArrowDownRight : Equal;
      return <article key={c.name} className="comparePanel">
        <div className="compareHeading">
          <h2>{c.name}</h2>
          <strong className="delta"><Icon size={18}/>{Number(c.change) === 0 ? "No change" : c.change + " " + c.unit + (c.percent ? " (" + c.percent + ")" : "")}</strong>
        </div>
        <div className="comparePair">
          {[older, newer].map((r,i) => <div key={r.id} className="compareValue">
            <small>{i ? "Later" : "Earlier"} · {date(r)}</small>
            <strong>{i ? c.current : c.previous} <small>{c.unit}</small></strong>
            <span className={"compareBadge " + c.statuses[i]}>{labels[c.statuses[i]]}</span>
            <small>Range {c.ranges[i] || "unavailable"}</small>
          </div>)}
        </div>
        {c.ranges[0] !== c.ranges[1] && <p className="rangeNote">The printed ranges differ. Each value uses its own report’s limits.</p>}
      </article>;
    })}
    <p>Check the lab methods before interpreting changes. Reports from the same day follow the order saved.</p>
  </>;
}

function Results({ older, newer }: { older: Report; newer: Report }) {
  const [result, setResult] = useState<Comparison>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    request<Comparison>("compare?first=" + older.id + "&second=" + newer.id)
      .then(data => { if (active) setResult(data); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [older.id, newer.id, attempt]);
  if (error) return <div role="alert">{error}<button onClick={() => { setError(""); retry(attempt + 1); }}>Try again</button></div>;
  if (!result) return <p role="status">Matching tests by name and unit…</p>;
  return <Changes changes={result.changes} older={older} newer={newer}/>;
}

export function Compare({reports, upload, initialReport}: {reports:Report[]; initialReport?: number; upload:()=>void}) {
  const options = reports.filter(r => r.rows.length).sort((a,b) => b.date.localeCompare(a.date) || b.id - a.id);
  const [pair, setPair] = useState(() => {
    const index = Math.max(0, options.findIndex(r => r.id === initialReport));
    const later = Math.max(0, Math.min(index, options.length - 2));
    return [options[later + 1]?.id, options[later]?.id];
  });
  const selected = options.filter(r => pair.includes(r.id));
  const [newer, older] = selected;
  return <div className="stack comparison">
    <h1>Compare reports</h1>
    {options.length < 2 ? <div className="comparePanel stack">
      <h2>{options.length ? "Add one more report" : "Start with two reports"}</h2>
      <p>Save reports for the same person with at least one matching test and unit. Reports without reviewed readings are excluded.</p>
      <button className="primary" onClick={upload}><Upload size={18}/>Upload report</button>
    </div> : <>
      <div className="comparePanel">
        <div className="comparePair selectors">
          {pair.map((id,i) => <label key={i}>{id === newer?.id ? "Later report" : "Earlier report"}
            <select value={id} onChange={event => setPair(pair.map((v,j) => j === i ? Number(event.target.value) : v))}>
              {options.map(r => <option key={r.id} disabled={r.id === pair[1-i]} value={r.id}>{date(r)} · {r.title}</option>)}
            </select>
          </label>)}
        </div>
        <p>Choose any two reports. Results appear in date order.</p>
      </div>
      {older && newer && <Results key={older.id + "-" + newer.id} older={older} newer={newer}/>}
    </>}
  </div>;
}
