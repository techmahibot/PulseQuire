import { Install } from "./Install";
import { useState } from "react";
import { CalendarDays, CalendarPlus, Check, Clock3, Flame, Pencil, Pill, Plus, Trash2, Trophy } from "lucide-react";
import type { Account, Medicine, Save } from "./client";
import { MedicineCalendar } from "./MedicineCalendar";
import { downloadReminder, ReminderSettings } from "./Reminders";
import "../app/medicines.css";

function ScheduleForm({medicine, save, close}: {medicine?: Medicine; save:Save; close:()=>void}) {
  return <form className="medBox stack" onSubmit={async e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (await save(medicine ? "medicines/" + medicine.id : "medicines", data, medicine ? "PATCH" : "POST")) close();
  }}>
    <h2>{medicine ? "Edit schedule" : "Add a daily medicine"}</h2>
    <div className="pair">
      <label>Medicine name<input autoFocus={!!medicine} name="name" defaultValue={medicine?.name} required maxLength={80} placeholder="As prescribed"/></label>
      <label>Daily time (IST)<input name="time" type="time" required defaultValue={medicine?.time}/></label>
    </div>
    <label>Note (optional)<input name="note" maxLength={100} defaultValue={medicine?.note} placeholder="Instructions from your prescription"/></label>
    <div className="actions"><button className="primary">{medicine ? "Save changes" : "Save medicine"}</button>
      <button type="button" onClick={close}>Cancel</button></div>
  </form>;
}

export function Medicines({user,save}: {user:Account;save:Save}) {
  const [editing,setEditing] = useState<number | "new" | null>(user.medicines.length ? null : "new");
  const [downloaded,setDownloaded] = useState<number>();
  const meds = [...user.medicines].sort((a,b)=>a.time.localeCompare(b.time));
  const done = meds.filter(m=>m.days.includes(user.today)).length;
  const close = () => setEditing(null);
  return <div className="medPage">
    <div className="medHeading"><h1>Medicines</h1>
      {editing === null && <button className="primary" onClick={()=>setEditing("new")}><Plus size={18}/>Add medicine</button>}
    </div>
    {meds.length > 0 && <button className="jumpCalendar" onClick={() => {
      const calendar = document.getElementById("medicine-calendar");
      calendar?.scrollIntoView({block:"start"});
      calendar?.focus({preventScroll:true});
    }}><CalendarDays size={17}/>View check-in calendar</button>}
    <ReminderSettings id={user.id}/>
    <Install/>
    {editing === "new" && <ScheduleForm save={save} close={close}/>}
    {meds.length ? <div className="medLayout">
      <div className="medSchedule">
        <div className="medToday">
          <div><span>Today · India time</span><h2>{done} of {meds.length} logged</h2></div>
          <div className="medRing" style={{background:"conic-gradient(#95edbd " + done/meds.length*100 + "%, #ffffff35 0)"}}>
            <span>{done === meds.length ? <Check/> : <Pill/>}</span>
          </div>
        </div>
        {meds.map(m => {
          if (editing === m.id) return <ScheduleForm key={m.id} medicine={m} save={save} close={close}/>;
          const taken = m.days.includes(user.today);
          return <section className="medBox dailyMed" key={m.id}>
            <div className="medHeading">
              <span className="medTime"><Clock3 size={16}/>{m.time} IST</span>
              <div className="medControls">
                <button aria-label={"Edit " + m.name} disabled={editing !== null} onClick={()=>setEditing(m.id)}><Pencil size={16}/></button>
                <button aria-label={"Remove " + m.name} onClick={()=>{
                  if(confirm("Delete this medicine and its log history? Remove any imported calendar reminders separately.")) void save("records/"+m.id,{},"DELETE");
                }}><Trash2 size={16}/></button>
              </div>
            </div>
            <h2>{m.name}</h2>
            {m.note && <p>{m.note}</p>}
            <div className="medStreaks"><span><Flame size={17}/>{m.streak} day streak</span>
              <span><Trophy size={16}/>Best · {m.best_streak} {m.best_streak === 1 ? "day" : "days"}</span></div>
            <div className="medActions">
              <button className={taken ? "medUndo" : "primary"} aria-pressed={taken}
                onClick={()=>save("medicines/"+m.id,{day:user.today,taken:!taken},"PUT")}>
                <Check size={17}/>{taken ? "Logged today · Undo" : "Mark as taken"}
              </button>
              <button onClick={()=>{downloadReminder(m,user.today); setDownloaded(m.id);}}><CalendarPlus size={17}/>Add to calendar</button>
            </div>
            {downloaded === m.id && <p role="status">Open the .ics file in your calendar and check its alert settings. It repeats daily and won’t sync with edits, check-ins or deletions here.</p>}
          </section>;
        })}
        <p>Streaks count consecutive days logged through today or yesterday. Only today’s check-ins can be changed.</p>
      </div>
      <MedicineCalendar key={user.today} today={user.today} medicines={meds}/>
    </div> : <p>Your calendar and streaks will appear after you add your first daily medicine.</p>}
  </div>;
}
