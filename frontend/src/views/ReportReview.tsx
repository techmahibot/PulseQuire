import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, FileText } from "lucide-react";
import { Review } from "./History";
import { ReportSummary } from "./ReportSummary";
import { request, type FamilyMember, type Row, type RangeStatus, type Page as ReportPage, type Save } from "./client";

const reportTabs = [
  ["summary", "Summary"],
  ["readings", "Review readings"],
  ["source", "Extracted text"],
] as const;
type ReportTab = (typeof reportTabs)[number][0];

export type ExtractedReport = {pages: ReportPage[]; rows: Row[]};

export function ReportReview({result, file, original, today, family, save, onBack, onRescan, backLabel = "New report", warnOnBack = false}: {
  result:ExtractedReport; file:File; original:string; today:string; family:FamilyMember[];
  save:Save; onBack:()=>void; onRescan?:()=>void; backLabel?:string; warnOnBack?:boolean;
}) {
  const { pages, rows: initialRows } = result;
  const [sourcePage, setSourcePage] = useState(1);
  const [activeTab, setActiveTab] = useState<ReportTab>("summary");
  const [copyStatus, setCopyStatus] = useState("Copy text");
  const [edited, setEdited] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const photo = file.type === "image/jpeg";
  const sourceLabel = photo ? "photo" : "PDF";

  useEffect(() => { heading.current?.focus(); }, []);
  function goBack() {
    if (!warnOnBack || (!edited && rows === initialRows) || confirm("Discard unsaved edits and return to the batch?")) {
      onBack();
    }
  }

  const [rows,setRows] = useState<Row[]>(initialRows);
  const [preview, setPreview] = useState<{rows: Row[]; statuses?: RangeStatus[]}>();
  useEffect(() => {
    if (!rows.length) return;
    let active = true;
    const timer = setTimeout(() => {
      request<RangeStatus[]>("reports/range-check", rows)
        .then(statuses => { if (active) setPreview({rows, statuses}); })
        .catch(() => { if (active) setPreview({rows}); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [rows]);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(pages.map(page => page.text).join("\n"));
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Select text to copy manually");
    }
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    const current = reportTabs.findIndex(([tab]) => tab === activeTab);
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (current + 1) % reportTabs.length; break;
      case "ArrowLeft": next = (current - 1 + reportTabs.length) % reportTabs.length; break;
      case "Home": next = 0; break;
      case "End": next = reportTabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActiveTab(reportTabs[next][0]);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  const current = pages.find(page => page.page === sourcePage) ?? pages[0];
  return <section className="results">
      <button className="dashLink" onClick={goBack}><ArrowLeft size={18} /> {backLabel}</button>
      <h1 ref={heading} tabIndex={-1}>Review your report</h1>
      <div className="summary">
        <FileText /><span>{file.name} · {pages.length} {pages.length === 1 ? "page" : "pages"}</span>
        <button onClick={copyText}>{copyStatus === "Copied" ? <Check /> : <Copy />} {copyStatus}</button>
        <span className="visuallyHidden" role="status">{copyStatus === "Copy text" ? "" : copyStatus}</span>
      </div>
      {original && <p className="reviewJump"><a href={original} target="_blank" rel="noreferrer">Open {photo ? "report photo" : "original PDF"}</a></p>}
      {onRescan && <button type="button" className="dashLink" onClick={onRescan}>Rescan photo</button>}
      <div className="reportTabs" role="tablist" aria-label="Report details" onKeyDown={navigateTabs}>
        {reportTabs.map(([tab, label]) =>
          <button key={tab} role="tab" id={"report-tab-" + tab} aria-selected={activeTab === tab}
            aria-controls={"report-panel-" + tab} tabIndex={activeTab === tab ? 0 : -1}
            onClick={() => setActiveTab(tab)}>{label}</button>)}
      </div>
      <section id="report-panel-summary" role="tabpanel" aria-labelledby="report-tab-summary" hidden={activeTab!=="summary"} className="reportSummaryPanel" tabIndex={0}>
        {!rows.length ? <p>No readings detected. Check the extracted text or add a measurement manually.</p>
          : preview?.rows !== rows ? <p role="status">Checking lab ranges…</p>
          : preview.statuses ? <ReportSummary rows={rows.map((row, i) => ({...row, status: preview.statuses?.[i]}))} />
          : <p role="alert">Range check unavailable. Review your values and try editing a reading to retry.</p>}
        {pages.some(page => page.source==="ocr") && <p className="reviewCallout">Some text came from a scan. Double-check values, decimals, units and ranges against the {sourceLabel}.</p>}
        {pages.some(page => page.source==="unreadable") && <p className="reviewCallout">Some pages had no readable text. Open the {sourceLabel} and check those pages.</p>}
        <button className="primary" onClick={() => {
          setActiveTab("readings");
          document.getElementById("report-tab-readings")?.focus();
        }}>Review and save <ArrowRight size={18}/></button>
      </section>
      <section onChange={() => setEdited(true)} id="report-panel-readings" role="tabpanel" aria-labelledby="report-tab-readings" hidden={activeTab!=="readings"} className="reviewEditor">
        <Review setValues={setRows} preview={preview} family={family} today={today} save={save} rows={rows} pages={pages} title={file.name ?? "Report"} />
      </section>
      <section id="report-panel-source" role="tabpanel" aria-labelledby="report-tab-source" hidden={activeTab!=="source"} className="sourcePanel">
        <h2 id="source-heading">Extracted text</h2>
        {pages.length > 1 && <label>Source page<select value={current.page} onChange={event => setSourcePage(Number(event.target.value))}>
          {pages.map(page => <option key={page.page} value={page.page}>Page {page.page}</option>)}
        </select></label>}
        <h3>Page {current.page}{current.source === "ocr" && " · OCR"}{current.source === "unreadable" && " · No readable text"}</h3>
        <pre tabIndex={0}>{current.text.trim() ? current.text : `Check the ${sourceLabel} for this page.`}</pre>
      </section>
    </section>;
}
