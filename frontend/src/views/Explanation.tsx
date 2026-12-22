import { useState } from "react";
import { Sparkles } from "lucide-react";
import { request } from "./client";

type Explanation = {provider:"local" | "gemini"; text:string};

export function ExplainReport({ id }: {id:number}) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Explanation>();
  const [error, setError] = useState("");
  async function generate() {
    setBusy(true);
    setError("");
    try {
      setAnswer(await request<Explanation>(`reports/${id}/explain`, { consent:true }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="reportExplain stack">
    <h3><Sparkles size={18} aria-hidden="true"/> Understand this report</h3>
    {answer && <div role="status">
      <strong>{answer.provider === "gemini" ? "Gemini explanation" : "AI unavailable · Local range summary"}</strong>
      <p>{answer.text}</p>
      <small>AI can make mistakes. Check the original and discuss these results with your clinician.</small>
    </div>}
    {error && <p role="alert">{error}</p>}
    {!answer && <p>Choose Explain to share recognized test names, counts and range categories with Google Gemini.
      Other labels stay private, as do exact results, personal details and the PDF.</p>}
    {answer?.provider !== "gemini" && <button type="button" onClick={generate} disabled={busy}>
      {busy ? "Preparing explanation…" : answer ? "Retry with Gemini" : "Explain with Gemini"}
    </button>}
  </section>;
}
