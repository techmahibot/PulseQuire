import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy, CupSoda, Leaf, LockKeyhole, Plus, Salad, Send, Sparkles, Utensils, Wheat } from "lucide-react";
import { request } from "./client";
import "../app/food.css";

const starters = [
  { title: "More fibre", question: "How can I add fibre to breakfast?", icon: Wheat },
  { title: "Less sugar", question: "What can I swap for sugary drinks?", icon: CupSoda },
  { title: "Less salt", question: "How can I cook with less salt?", icon: Utensils },
  { title: "More vegetables", question: "How can I add vegetables to lunch?", icon: Salad },
];
const topics = { fibre: "Fibre", sugar: "Sugar", salt: "Salt", vegetables: "Vegetables", fat: "Cooking fats", balanced: "Balanced meals" };
type Context = {topic: keyof typeof topics; meal: string | null; diet: string | null; style: string | null};
type Reply = {text: string; provider?: "gemini"; clinical?: boolean; context?: Context};
type Turn = {question: string; reply?: Reply; error?: string};

function Answer({reply}: {reply: Reply}) {
  const [copy, setCopy] = useState("Copy");
  const source = reply.provider === "gemini" ? "Gemini" : reply.clinical ? "PulseQuire guidance" : "PulseQuire food guide";
  return <div className="foodAnswer">
    <div className="foodByline"><Sparkles size={16}/>{source}
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(reply.text); setCopy("Copied"); }
        catch { setCopy("Select text to copy"); }
      }}>{copy === "Copied" ? <Check size={15}/> : <Copy size={15}/>}{copy}</button>
    </div>
    <p>{reply.text}</p>
    {reply.context && !reply.provider && <small>Gemini is unavailable. This general tip may not match your preferences.</small>}
    {reply.context && reply.provider && <small>{[topics[reply.context.topic], reply.context.meal, reply.context.diet, reply.context.style].filter(Boolean).join(" · ")}</small>}
  </div>;
}

export function Food() {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const last = turns.at(-1);
  const busy = !!last && !last.reply && !last.error;
  const context = last?.reply?.context;
  const canRefine = context && last?.reply?.provider === "gemini";
  const followUps = canRefine ? [
    context.meal === "dinner" ? "What about breakfast?" : "What about dinner?",
    context.style === "quick" ? "Make it budget friendly" : "Make it quick",
    context.diet === "vegan" ? "Try a snack" : context.diet === "vegetarian" ? "Make it vegan" : "Make it vegetarian",
  ] : starters.filter(item => item.question !== last?.question).map(item => item.question);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns]);

  async function ask(value: string, retry = false) {
    const question = value.trim();
    if (!question || busy) return;
    const history = retry ? turns.slice(0,-1) : turns;
    setTurns([...history, {question}]);
    if (value === draft) setDraft("");
    try {
      const reply = await request<Reply>("food", {question, context: history.at(-1)?.reply?.context});
      setTurns([...history, {question, reply}]);
    } catch (cause) {
      setTurns([...history, {question, error: (cause as Error).message}]);
    }
  }

  return <div className="foodChat">
    <div className="foodHeading">
      <h1>Food assistant</h1>
      {last && <button disabled={busy} onClick={() => {
        setTurns([]); setDraft(""); input.current?.focus();
      }}><Plus size={17}/>New chat</button>}
    </div>
    <div className="foodSurface">
      {!last ? <div className="foodIntro">
        <span className="foodMark"><Leaf size={30}/><Sparkles size={17}/></span>
        <h2>What’s on your plate?</h2>
        <p>Pick a goal or ask for a meal idea. Try “a quick vegetarian lunch”.</p>
        <div className="foodStarters">
          {starters.map(({title,question,icon: Icon}) => <button key={title} onClick={() => ask(question)}>
            <Icon size={22}/><span><strong>{title}</strong>{question}</span><ArrowUpRight size={17}/>
          </button>)}
        </div>
      </div> : <>
        <div ref={log} className="foodLog" role="log" aria-label="Food conversation" tabIndex={0}>
          {turns.map(({question,reply,error},i) => <div key={i}>
            <div className="foodQuestion">{question}</div>
            {reply ? <Answer reply={reply}/> : error ?
              <div className="foodError" role="alert">{error}<button onClick={() => ask(question,true)}>Try again</button></div>
              : <p className="foodLoading"><Sparkles size={18}/>Finding a food idea…</p>}
          </div>)}
        </div>
        {!busy && !last.error && <div className="foodFollow">
          <small>{canRefine ? "Refine this idea" : "Try a general topic"}</small>
          <div>{followUps.map(q => <button key={q} onClick={() => ask(q)}>{q}</button>)}</div>
        </div>}
      </>}
      <form onSubmit={event => {event.preventDefault(); void ask(draft);}}>
        <textarea aria-label="Ask about food" ref={input} value={draft} onChange={e => setDraft(e.target.value)}
          rows={2} maxLength={500} placeholder={canRefine ? "Ask a follow-up or try a new topic…" : "Ask about breakfast, snacks or food swaps…"}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            }
          }}/>
        <button aria-label="Send question" disabled={busy || !draft.trim()}><Send size={20}/></button>
      </form>
      <div className="foodPrivacy"><LockKeyhole size={15}/>Gemini receives preset topics only. Your wording and reports stay with PulseQuire.</div>
    </div>
    <p className="foodFoot">For personal lab results or dietary restrictions, ask a clinician. <a href="https://www.who.int/news-room/fact-sheets/detail/healthy-diet" target="_blank" rel="noreferrer">WHO healthy diet guidance</a></p>
  </div>;
}
