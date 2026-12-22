"use client";

import { ThemePicker } from "../../views/Theme";
import { useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, ExternalLink, FileText } from "lucide-react";
import { ReportSummary } from "../../views/ReportSummary";
import { ReportGuide } from "../../views/ReportGuide";
import samples from "../../views/sampleReports.json";
import type { Row } from "../../views/client";
import "./demo.css";

export default function Demo() {
  const [index, setIndex] = useState(0);
  const sample = samples[index];
  const report = { title: sample.title, rows: sample.rows as Row[] };

  return <>
    <header><div className="demoBar">
      <Link href="/" className="brand"><Activity aria-hidden="true"/>PulseQuire</Link>
      <ThemePicker/>
      <Link href="/" className="demoLogin">Sign in <ArrowRight size={16}/></Link>
    </div></header>
    <main className="samplePreview">
      <p className="sampleEyebrow">Interactive preview · Fictional data</p>
      <h1>Explore a lab report</h1>
      <div className="sampleSelector" role="group" aria-label="Choose a sample report">
        {samples.map((item, i) => <button key={item.file} aria-pressed={i === index}
          onClick={() => setIndex(i)}><FileText size={18}/>{item.title}</button>)}
      </div>
      <div className="sampleColumns" key={sample.file}>
        <section className="sampleSheet">
          <div className="sampleMeta">
            <span>{new Date(sample.date).toLocaleDateString("en-GB", {timeZone:"UTC", dateStyle:"medium"})}</span>
            <a href={"/samples/" + sample.file} target="_blank" rel="noreferrer">Open original PDF <ExternalLink size={15}/></a>
          </div>
          <ReportSummary rows={report.rows}/>
        </section>
        <aside className="sampleSheet">
          <ReportGuide report={report} expanded />
        </aside>
      </div>
    </main>
  </>;
}
