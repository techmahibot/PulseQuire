import { useState } from "react";
import type { RangeStatus, Report } from "./client";

const cbcSource = "https://medlineplus.gov/lab-tests/complete-blood-count-cbc/";
const lipidSource = "https://medlineplus.gov/lab-tests/cholesterol-levels/";
const glossary: Record<string, { en: string; hi: string; source: string }> = {
  haemoglobin: {
    en: "Haemoglobin is a protein in red blood cells that carries oxygen.",
    hi: "हीमोग्लोबिन लाल रक्त कोशिकाओं का एक प्रोटीन है जो ऑक्सीजन ले जाता है।",
    source: cbcSource,
  },
  wbc: {
    en: "This measurement counts white blood cells, which help the body fight infection.",
    hi: "यह माप सफेद रक्त कोशिकाओं की संख्या बताता है। ये कोशिकाएँ शरीर को संक्रमण से लड़ने में मदद करती हैं।",
    source: cbcSource,
  },
  platelets: {
    en: "Platelets are blood cell fragments that help form clots.",
    hi: "प्लेटलेट्स रक्त कोशिकाओं के छोटे अंश हैं जो खून का थक्का बनाने में मदद करते हैं।",
    source: cbcSource,
  },
  "total cholesterol": {
    en: "Total cholesterol measures the cholesterol in your blood across different types.",
    hi: "कुल कोलेस्ट्रॉल रक्त में मौजूद अलग-अलग प्रकार के कोलेस्ट्रॉल की कुल मात्रा बताता है।",
    source: lipidSource,
  },
  "hdl cholesterol": {
    en: "HDL is a lipoprotein that carries cholesterol back to the liver.",
    hi: "एचडीएल एक लिपोप्रोटीन है जो कोलेस्ट्रॉल को वापस यकृत तक ले जाता है।",
    source: lipidSource,
  },
  triglycerides: {
    en: "Triglycerides are a type of fat measured in the blood.",
    hi: "ट्राइग्लिसराइड्स एक प्रकार की वसा हैं जिनकी मात्रा रक्त में मापी जाती है।",
    source: lipidSource,
  },
};

const labels: Record<"en" | "hi", Record<RangeStatus, string>> = {
  en: {
    above: "The value is above the reported range.",
    below: "The value is below the reported range.",
    within: "The value is within the reported range.",
    unknown: "PulseQuire could not assess this value against the printed range.",
  },
  hi: {
    above: "मान रिपोर्ट में दी गई सीमा से अधिक है।",
    below: "मान रिपोर्ट में दी गई सीमा से कम है।",
    within: "मान रिपोर्ट में दी गई सीमा के भीतर है।",
    unknown: "इस मान का रिपोर्ट में दी गई सीमा से आकलन नहीं हो सका।",
  },
};

export function ReportGuide({ report, expanded }: { report: Pick<Report, "title" | "rows">; expanded?: boolean }) {
  const [language, setLanguage] = useState<"en" | "hi">("en");
  const [test, setTest] = useState("");
  const [question, setQuestion] = useState("reading");
  if (!report.rows.length) return null;
  const reading = report.rows.find(row => row.name === test) ?? report.rows[0];
  const hindi = language === "hi";
  const definition = glossary[reading.name.trim().toLowerCase()];
  const value = reading.value + " " + reading.unit;
  return <details className="visitNotes" open={expanded}>
    <summary>Ask about this report</summary>
    <div className="stack">
      <div className="pair">
        <label>Measurement<select value={reading.name} onChange={event => setTest(event.target.value)}>
          {report.rows.map(row => <option key={row.name}>{row.name}</option>)}
        </select></label>
        <label>Explanation language<select value={language} onChange={event => setLanguage(event.target.value === "hi" ? "hi" : "en")}>
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
        </select></label>
        <label>Question<select value={question} onChange={event => setQuestion(event.target.value)}>
          <option value="reading">What did the lab report?</option>
          <option value="range">How does it compare with its range?</option>
          <option value="visit">What could I ask my doctor?</option>
        </select></label>
      </div>
      <div className="guideAnswer" aria-live="polite" lang={language}>
        {question === "reading" && <>
          <p>{reading.name} · <strong>{value}</strong></p>
          {definition && <p>{definition[language]}</p>}
        </>}
        {question === "range" && <>
          <p>{hindi ? "दर्ज मान" : "Reviewed value"} · <strong>{value}</strong></p>
          <p>{hindi ? "रिपोर्ट में दी गई सीमा" : "Printed range"} · {reading.reference || (hindi ? "उपलब्ध नहीं" : "Unavailable")}</p>
          <p>{labels[language][reading.status ?? "unknown"]}</p>
        </>}
        {question === "visit" && <p>{hindi
          ? `“मेरे अन्य परिणामों के साथ ${reading.name} के ${value} मान को कैसे समझना चाहिए?”`
          : `“How should I interpret my ${reading.name} reading of ${value} alongside my other results?”`}</p>}
        <p>{hindi ? "स्रोत" : "Source"} · {report.title} · {hindi ? "पृष्ठ" : "Page"} {reading.page}</p>
        <a href={question === "reading" && definition ? definition.source :
          "https://medlineplus.gov/lab-tests/how-to-understand-your-lab-results/"} target="_blank" rel="noreferrer">
          {hindi ? "और पढ़ें" : "Learn more"} · MedlinePlus
        </a>
      </div>
    </div>
  </details>;
}
