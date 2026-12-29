import { useEffect, useRef, useState } from "react";
import {
  Camera, ChevronRight, ClipboardList, FileQuestion,
  FolderOpen, ScanLine, LoaderCircle, PencilLine, Upload, X,
} from "lucide-react";

import Image from "next/image";
import { isReportPhoto, photoPdf, prepareReportPhoto } from "./reportPhoto";
import "../app/report-photo.css";

import { ReportBatch } from "./ReportBatch";
import { isReportPdf, maxBatchFiles, pdfProblem } from "./batchExtraction";
import { ReportReview, type ExtractedReport } from "./ReportReview";
import { request, type FamilyMember, type Save } from "./client";

const samples = [
  { name: "05-lipid-table.pdf", title: "Lipid panel table", description: "Results in a PDF table", icon: ClipboardList },
  { name: "04-scanned-cbc.pdf", title: "Scanned CBC", description: "Text extracted from a scan", icon: ScanLine },
  { name: "01-standard.pdf", title: "Standard CBC", description: "Complete blood count", icon: ClipboardList },
  { name: "02-missing-range.pdf", title: "Missing range", description: "Blank reference range", icon: FileQuestion },
  { name: "03-typo.pdf", title: "Value typo", description: "Incorrect decimal placement", icon: PencilLine },
];

const maxUploadMB = process.env.NEXT_PUBLIC_HOSTED === "1" ? 4 : 10;
export default function ReportUpload({today, save, family, onViewReports, focusSamples = false}: {today:string; save:Save; family:FamilyMember[]; onViewReports:()=>void; focusSamples?: boolean}) {
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sampleList = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const [batch, setBatch] = useState<File[]>();
  const [rotation, setRotation] = useState("0");
  const [acknowledged, setAcknowledged] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ExtractedReport | null>(null);
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [original, setOriginal] = useState("");
  const reviewing = Boolean(result);
  const working = busy || preparing;
  const photo = file?.type === "image/jpeg";
  const sourceLabel = photo ? "photo" : "PDF";

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    heading.current?.focus();
  }, [reviewing, batch]);

  useEffect(() => {
    if (original) return () => URL.revokeObjectURL(original);
  }, [original]);

  useEffect(() => {
    if (!focusSamples) return;
    sampleList.current?.focus({ preventScroll: true });
    sampleList.current?.scrollIntoView({ block: "start" });
  }, [focusSamples]);

  function reset() {
    if (reviewing) focusHeading.current = true;
    setOriginal("");
    setFile(null);
    setAcknowledged(false);
    setRotation("0");
    setResult(null);
    setError("");
  }

  async function select(files: FileList | null) {
    if (!files?.length || working) return;
    const candidate = files[0];
    if (files.length > maxBatchFiles) return setError(`Choose up to ${maxBatchFiles} PDFs at a time.`);
    if (files.length > 1) {
      if (!Array.from(files).some(isReportPdf)) return setError("Choose up to five PDFs or one photo.");
      reset();
      setBatch(Array.from(files));
      return;
    }
    if (!candidate.size) return setError("This file is empty. Choose another report.");
    if (isReportPdf(candidate)) {
      const error = pdfProblem(candidate, maxUploadMB);
      if (error) return setError(error);
      reset();
      setFile(candidate.type ? candidate : new File([candidate], candidate.name, { type: "application/pdf" }));
      return;
    }
    if (!isReportPhoto(candidate)) return setError("Choose a PDF or a report photo, such as JPEG or PNG.");
    setError("");
    setPreparing(true);
    try {
      const prepared = await prepareReportPhoto(candidate);
      reset();
      setFile(prepared);
      setOriginal(URL.createObjectURL(prepared));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPreparing(false);
    }
  }

  async function extract(source: File | string) {
    if (working || (typeof source !== "string" && !acknowledged)) return;
    setError("");
    setBusy(true);
    try {
      let pdf: File;
      if (typeof source === "string") {
        const sample = await fetch("/api/sample?name=" + source);
        if (!sample.ok) throw new Error("Could not open this sample. Try again or choose another sample.");
        pdf = new File([await sample.blob()], source, { type: "application/pdf" });
      } else {
        pdf = source.type === "image/jpeg" ? await photoPdf(source) : source;
        if (pdf.size > maxUploadMB * 1024 * 1024) {
          throw new Error("This photo is too large to scan. Retake it with the page filling the frame or choose a smaller photo.");
        }
      }
      const body = new FormData();
      body.append("file", pdf);
      body.append("acknowledged", "true");
      if (typeof source !== "string") body.append("rotation", rotation);
      const result = await request<ExtractedReport>("reports/upload", body);
      if (typeof source === "string" || source.type === "application/pdf") {
        setOriginal(URL.createObjectURL(pdf));
        setFile(pdf);
      }
      setResult(result);
      window.scrollTo(0, 0);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (batch) {
    return <ReportBatch files={batch} maxMB={maxUploadMB} today={today} family={family} save={save}
      onDone={() => { focusHeading.current = true; setBatch(undefined); }} onViewReports={onViewReports}/>;
  }

  if (result && file) {
    return <ReportReview result={result} file={file} original={original} today={today} family={family} save={save}
      onBack={reset} onRescan={photo ? () => { focusHeading.current = true; setResult(null); } : undefined}/>;
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>Upload a lab report</h1>
      <p className="intro">Take a photo, upload up to five PDFs, or try a fictional sample.</p>
      <section aria-busy={working} className={dragging ? "drop active" : "drop"}
        onDragOver={event => { event.preventDefault(); if (!working) setDragging(true); }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          select(event.dataTransfer.files);
        }}>
        <input ref={camera} type="file" accept="image/*" capture="environment" aria-label="Camera photo" hidden
          onChange={event => { void select(event.target.files); event.target.value = ""; }} />
        <input ref={picker} type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif" aria-label="Report file" hidden
          onChange={event => { void select(event.target.files); event.target.value = ""; }} />
        <h2>{file ? file.name : "Add a report"}</h2>
        <p>{file ? `${photo ? "Photo" : "PDF"}, ${Math.ceil(file.size / 1024)} KB` : `Keep the page flat and well lit. You can also drop in a photo or PDFs up to ${maxUploadMB} MB each.`}</p>
        {photo && original && <Image className="reportPhoto" src={original} alt="Report photo preview"
          width={320} height={360} unoptimized />}
        {file && <label className="scanRotation">Scan rotation<select value={rotation} disabled={working}
          onChange={event => setRotation(event.target.value)}>
          <option value="0">Auto · retry rotated scans</option>
          <option value="90">Rotate clockwise 90°</option>
          <option value="180">Rotate 180°</option>
          <option value="270">Rotate counterclockwise 90°</option>
        </select></label>}
        {file && <label className="check uploadConsent">
          <input type="checkbox" checked={acknowledged} disabled={working} onChange={event => setAcknowledged(event.target.checked)} />
          I agree to send this {sourceLabel} to PulseQuire to extract its text.
        </label>}
        <div className="actions">
          {file ? <button className="primary" disabled={working || !acknowledged} onClick={() => extract(file)}>
            {busy ? <><LoaderCircle className="spin" /> Reading {sourceLabel}…</> : <><Upload /> Upload and extract</>}
          </button> : <button className="primary" disabled={working} onClick={() => camera.current?.click()}>
            <Camera size={19}/>Take photo
          </button>}
          {photo && <button disabled={working} onClick={() => camera.current?.click()}><Camera size={17}/>Retake photo</button>}
          <button disabled={working} onClick={() => picker.current?.click()}><FolderOpen size={18}/>{file ? "Change file" : "Browse files"}</button>
          {file && <button disabled={working} onClick={reset}><X size={17} /> Clear</button>}
        </div>
      </section>
      {preparing && <p className="uploadStatus" role="status">Preparing the photo on this device…</p>}
      {busy && <p className="uploadStatus" role="status">Reading your {sourceLabel}. Scans can take a little longer.</p>}
      {error && <p role="alert">{error}</p>}
      <section className="samples" ref={sampleList} tabIndex={-1} aria-label="Sample reports">
        <h2>Sample reports</h2>
        <p>Opening a sample sends its fictional PDF for text extraction.</p>
        <div className="cards">
          {samples.map(({ name, title, description, icon: Icon }) => (
            <button key={name} disabled={working} onClick={() => extract(name)}>
              <Icon className="sampleIcon" size={20} aria-hidden="true" />
              <span><strong>{title}</strong>{description}</span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
