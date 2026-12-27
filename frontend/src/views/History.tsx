import { ExplainReport } from "./Explanation";
import { ReportSummary } from "./ReportSummary";
import { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Download, Plus, Printer, Trash2, X } from "lucide-react";
import { ReportGuide } from "./ReportGuide";
import { downloadVisit, type Account, type FamilyMember, type Report, type RangeStatus, type Row, type Save } from "./client";

const rangeLabels = {
  above: "↑ Above reported range",
  below: "↓ Below reported range",
  within: "Within reported range",
  unknown: "Unable to assess",
};

function RangeLabel({status}: {status: RangeStatus}) {
  return <span className={"rangeLabel " + status}>{rangeLabels[status]}</span>;
}

export function Review({ rows: values, setValues, preview, title, today, save, pages, family }: Omit<Report,"date"|"id"> & {today:string; save:Save; family:FamilyMember[]; setValues:(rows:Row[])=>void; preview?:{rows:Row[]; statuses?:RangeStatus[]}}) {
  const [confirmed, setConfirmed] = useState(false);
  function update(next: Row[]) {
    setValues(next);
    setConfirmed(false);
  }
  return <form className="stack panel" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save("reports", { title:data.get("title"), collected:data.get("date"), pages, rows:values, confirmed, family_id:Number(data.get("family")) || null });
  }}>
    <h2>Review before saving</h2>
    <p>Check each reading against the original report. Leave the range blank if the lab didn’t print one.</p>
    <div className="pair">
      <label>Report name<input required name="title" defaultValue={title} maxLength={150}/></label>
      <label>Report date<input required name="date" type="date" max={today}/></label>
    </div>
    {family.length > 0 && <label>Report belongs to<select name="family">
      <option value="">Me</option>
      {family.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select></label>}
    {!values.length && <p>No measurements selected. Add a row to enable comparisons or save the text alone.</p>}
    {values.map((row, i) => <div className="fields" key={i}>
      <div className="rangePreview">
        {preview?.rows === values && preview.statuses?.[i]
          ? <RangeLabel status={preview.statuses[i]} />
          : <small>{preview?.rows === values ? "Range check unavailable" : "Checking range…"}</small>}
      </div>
      {(["name","value","unit","reference"] as const).map((key,j) => <label key={key}>
        {["Test","Value","Unit","Range"][j]}
        <input value={row[key]} required={key !== "reference"} onChange={e => update(values.map((v,k) => k === i ? {...v,[key]: e.target.value} : v))}/>
      </label>)}
      <label>Page<select value={row.page} onChange={e => update(values.map((v,k) => k === i ? {...v,page:Number(e.target.value)} : v))}>
        {pages.map(p => <option key={p.page}>{p.page}</option>)}
      </select></label>
      <button type="button" aria-label={"Remove row "+(i+1)} onClick={() => update(values.filter((_,k) => k !== i))}><X size={18}/></button>
    </div>)}
    <button type="button" onClick={() => update([...values,{name:"",value:"",unit:"",reference:"",page:1}])}><Plus size={18}/>Add measurement</button>
    <label className="check"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} required/>I checked the date and values against the report.</label>
    <button className="primary" disabled={!confirmed}>Save report</button>
  </form>;
}

const groupOrder: RangeStatus[] = ["above", "below", "unknown", "within"];

export function ReportReadings({ rows }: { rows: Row[] }) {
  if (!rows.length) return <p>This report has no reviewed measurements.</p>;
  const groups: Record<RangeStatus, Row[]> = { above: [], below: [], within: [], unknown: [] };
  for (const row of rows) groups[row.status ?? "unknown"].push(row);
  return <div className="reportReadings">
    {groupOrder.map(status => {
      const rows = groups[status];
      if (!rows.length) return null;
      return <section key={status} aria-label={rangeLabels[status]}>
        <h3><RangeLabel status={status} /> <span>({rows.length})</span></h3>
        <ul>
          {rows.map(row => <li key={row.name} className="readingResult">
            <strong>{row.name} · {row.value} {row.unit}</strong>
            <small>Reported range {row.reference || "unavailable"} · Page {row.page}</small>
          </li>)}
        </ul>
      </section>;
    })}
  </div>;
}

type VisitNotes = { questions: string; concerns: string };

export function History({user, save, reports = user.reports, focusedReport}:{user:Account;save:Save;reports?:Report[];focusedReport?:number}) {
  const [printReport, setPrintReport] = useState<{ report: Report; visit?: VisitNotes } | null>(null);

  useEffect(() => {
    const clearSummary = () => setPrintReport(null);
    window.addEventListener("afterprint", clearSummary);
    return () => window.removeEventListener("afterprint", clearSummary);
  }, []);

  function printSummary(report: Report, visit?: VisitNotes) {
    flushSync(() => setPrintReport({ report, visit }));
    window.print();
  }

  useEffect(() => {
    if (!focusedReport) return;
    const report = document.getElementById("report-" + focusedReport);
    report?.scrollIntoView({ block: "start" });
    report?.querySelector("summary")?.focus({ preventScroll: true });
  }, [focusedReport]);

  const nameFor = (report: Report) => user.family.find(member => member.id === report.family_id)?.name;

  if (!reports.length) return <p className="panel">Your saved reports will appear here.</p>;
  return <>
    {reports.map(report =>
    <details key={report.id + "/" + (focusedReport === report.id)} id={"report-" + report.id} className="panel" open={focusedReport === report.id || undefined}>
      <summary>{report.title} · {report.date}{nameFor(report) && " · " + nameFor(report)}</summary>
      <ReportSummary rows={report.rows} />
      {report.rows.length > 0 && <ExplainReport id={report.id} />}
      <ReportGuide report={report} />
      <button type="button" onClick={() => printSummary(report)}><Printer size={18} />Print summary</button>
      <VisitExport report={report} print={printSummary} />
      <details className="visitNotes"><summary>View extracted text</summary>
      {report.pages.map(p => <div key={p.page}><h3>Source · Page {p.page}{p.source === "ocr" && " · OCR"}</h3><pre>{p.text || "No readable text on this page."}</pre></div>)}
      </details>
      <button onClick={() => {
        if (confirm("Delete this report and its measurements?")) save("records/"+report.id, {}, "DELETE");
      }}><Trash2 size={16}/>Delete report</button>
    </details>)}
    {printReport && createPortal(
      <section className="printReport">
        <p>PulseQuire · {printReport.visit ? "Doctor visit summary" : "Report summary"}</p>
        <h1>{printReport.report.title}</h1>
        <p>Report date {printReport.report.date}</p>
        {nameFor(printReport.report) && <p>Profile · {nameFor(printReport.report)}</p>}
        <ReportReadings rows={printReport.report.rows} />
        {printReport.visit?.concerns && <><h2>Concerns</h2><p className="printedNote">{printReport.visit.concerns}</p></>}
        {printReport.visit?.questions && <><h2>Questions for your doctor</h2><p className="printedNote">{printReport.visit.questions}</p></>}
        <p>Page numbers refer to the original report. Bring the original when discussing these results with your clinician.</p>
      </section>,
      document.body,
    )}
  </>;
}

function VisitExport({report, print}: {report:Report; print:(report:Report, notes:VisitNotes)=>void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <details className="visitNotes">
    <summary>Prepare for a doctor visit · Download PDF</summary>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const notes = {
        concerns: String(fields.get("concerns") ?? "").trim(),
        questions: String(fields.get("questions") ?? "").trim(),
      };
      setError("");
      if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "print") {
        print(report, notes);
        return;
      }
      setBusy(true);
      try { await downloadVisit(report, notes); }
      catch (cause) { setError((cause as Error).message); }
      finally { setBusy(false); }
    }}>
      <p>The PDF includes the profile name, report date, reviewed readings and optional notes. Notes go to the server only to create the download and aren’t saved. Keep the file private.</p>
      <label>Concerns<textarea name="concerns" rows={3} maxLength={1500} /></label>
      <label>Questions for your doctor<textarea name="questions" rows={3} maxLength={1500} /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}><Download size={18}/>{busy ? "Preparing PDF…" : "Download doctor PDF"}</button>
      <button value="print"><Printer size={18} />Print visit summary</button>
    </form>
  </details>;
}
