import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { ReportReview, type ExtractedReport } from "./ReportReview";
import { request, type FamilyMember, type Save } from "./client";
import { pdfProblem, runReportBatch } from "./batchExtraction";
import "../app/report-batch.css";

type Entry = {
  file:File; rotation:string;
} & ({status:"pending" | "reading" | "saved"} |
     {status:"invalid" | "failed"; error:string} |
     {status:"ready"; result:ExtractedReport});

const labels = {pending:"Ready to upload", reading:"Extracting…", ready:"Ready to review", failed:"Upload failed", invalid:"File skipped", saved:"Saved"};

export function ReportBatch({files, maxMB, today, family, save, onDone, onViewReports}: {
  files:File[]; maxMB:number; today:string; family:FamilyMember[]; save:Save;
  onDone:()=>void; onViewReports:()=>void;
}) {
  const [entries, setEntries] = useState<Entry[]>(() => files.map(file => {
    const error = pdfProblem(file, maxMB);
    return error ? {file, status:"invalid", error, rotation:"0"} : {file, status:"pending", rotation:"0"};
  }));
  const [acknowledged, setAcknowledged] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [review, setReview] = useState<{index:number; url:string}>();
  const controller = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const active = review ? entries[review.index] : undefined;
  const pending = entries.flatMap((entry, index) => entry.status === "pending" ? [index] : []);
  const saved = entries.filter(entry => entry.status === "saved").length;
  const ready = entries.filter(entry => entry.status === "ready").length;

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (review) return () => URL.revokeObjectURL(review.url);
    heading.current?.focus();
  }, [review]);

  function update(index: number, entry: Entry) {
    setEntries(previous => previous.map((current, position) => position === index ? entry : current));
  }

  async function upload(indices: number[]) {
    if (!acknowledged || controller.current || !indices.length) return;
    const run = new AbortController();
    controller.current = run;
    setProcessing(true);
    try {
      await runReportBatch(indices, async index => {
        const {file, rotation} = entries[index];
        const form = new FormData();
        const pdf = file.type ? file : new File([file], file.name, {type:"application/pdf"});
        form.append("file", pdf);
        form.append("acknowledged", "true");
        form.append("rotation", rotation);
        const result = await request<ExtractedReport>("reports/upload", form, "POST", run.signal);
        if (!result.pages?.length) throw new Error("The server returned no pages. Try uploading again.");
        return result;
      }, (index, state) => update(index, {...entries[index], ...state}), run.signal);
    } finally {
      controller.current = null;
      if (!run.signal.aborted) setProcessing(false);
    }
  }

  if (review && active?.status === "ready") {
    const saveReport:Save = async (path, data, method) => {
      if (!await save(path, data, method, {stayOnUpload:true})) return false;
      update(review.index, {file:active.file, rotation:active.rotation, status:"saved"});
      setReview(undefined);
      return true;
    };
    return <ReportReview result={active.result} file={active.file} original={review.url} today={today}
      family={family} save={saveReport} onBack={() => setReview(undefined)} backLabel="Back to batch" warnOnBack/>;
  }

  function finish(action: () => void) {
    if (!ready || confirm("Leave the batch and discard reports you haven’t saved?")) action();
  }

  return <section className="reportBatch">
    <h1 ref={heading} tabIndex={-1}>Review a batch of PDFs</h1>
    <p role="status">{saved} of {entries.length} saved · {ready} ready to review</p>
    <ol className="batchFiles">
      {entries.map((entry, index) => <li key={index} className="panel">
        <div className="batchFileTitle"><FileText size={18} aria-hidden="true"/><strong>{entry.file.name}</strong></div>
        <p><span className="batchStatus" data-status={entry.status}>{labels[entry.status]}</span></p>
        {"error" in entry && <p role="alert">{entry.error}</p>}
        {entry.status === "ready" && <button className="primary" disabled={processing}
          aria-label={`Review ${entry.file.name}`} onClick={() => {
            const file = new Blob([entry.file], {type:"application/pdf"});
            setReview({index, url:URL.createObjectURL(file)});
          }}>Review report</button>}
        {(entry.status === "pending" || entry.status === "failed") && <label className="scanRotation">
          Scan rotation<select value={entry.rotation} disabled={processing} onChange={event => update(index, {...entry, rotation:event.target.value})}>
            <option value="0">Auto</option><option value="90">Clockwise 90°</option>
            <option value="180">180°</option><option value="270">Counterclockwise 90°</option>
          </select>
        </label>}
        {entry.status === "failed" && <button disabled={processing} aria-label={`Retry ${entry.file.name}`}
          onClick={() => upload([index])}>Retry upload</button>}
      </li>)}
    </ol>
    {pending.length > 0 && <label className="check uploadConsent">
      <input type="checkbox" checked={acknowledged} disabled={processing} onChange={event=>setAcknowledged(event.target.checked)}/>
      I agree to send these PDFs to PulseQuire to extract their text.
    </label>}
    <div className="actions">
      {pending.length > 0 && <button className="primary" disabled={processing || !acknowledged}
        onClick={() => upload(pending)}>Upload and extract PDFs</button>}
      <button disabled={processing} onClick={() => finish(onDone)}>Start another upload</button>
      {saved > 0 && <button onClick={() => finish(onViewReports)} disabled={processing}>Open report library</button>}
    </div>
    {processing && <p role="status">Extracting reports one at a time. Keep this page open.</p>}
  </section>;
}
