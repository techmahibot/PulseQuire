import { Install } from "./Install";
import { useState } from "react";
import { CalendarDays, CalendarPlus, Check, Clock3, Flame, Pencil, Pill, Plus, Trash2, Trophy } from "lucide-react";
import { downloadMedicineCalendar, type Account, type Save } from "./client";
import { MedicineAdherence } from "./MedicineAdherence";
import { MedicineCalendar } from "./MedicineCalendar";
import { ReminderTimeZone, zoneLabel } from "./ReminderTimeZone";
import { ReminderSettings } from "./Reminders";
import "../app/medicines.css";

import { ScheduleForm, Stock } from "./MedicineStock";

export function Medicines({user,save}: {user:Account;save:Save}) {
  const [editing,setEditing] = useState<number | "new" | null>(user.medicines.length ? null : "new");
  const [downloaded,setDownloaded] = useState<number>();
  const [downloadError, setDownloadError] = useState<number>();
  const [downloading, setDownloading] = useState<number>();
  async function download(id: number) {
    setDownloading(id);
    setDownloaded(undefined);
    setDownloadError(undefined);
    try {
      await downloadMedicineCalendar(id);
      setDownloaded(id);
    } catch {
      setDownloadError(id);
    } finally {
      setDownloading(undefined);
    }
  }
  const meds = [...user.medicines].sort((a,b)=>a.time.localeCompare(b.time));
  const done = meds.reduce((n,m)=>n+m.logged.length,0);
  const total = meds.reduce((n,m)=>n+m.times.length,0);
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
    {meds.length > 0 && <a className="dashLink" href="#medicine-adherence">View adherence charts</a>}
    <ReminderTimeZone zone={user.reminder_timezone} save={save}/>
    <ReminderSettings id={user.id}/>
    <Install/>
    {editing === "new" && <ScheduleForm zone={user.reminder_timezone} save={save} close={close}/>}
    {meds.length ? <div className="medLayout">
      <div className="medSchedule">
        <div className="medToday">
          <div><span>Today · {zoneLabel(user.reminder_timezone)}</span><h2>{done} of {total} doses logged</h2></div>
          <div className="medRing" style={{background:"conic-gradient(#95edbd " + done/total*100 + "%, #ffffff35 0)"}}>
            <span>{done === total ? <Check/> : <Pill/>}</span>
          </div>
        </div>
        {meds.map(m => {
          if (editing === m.id) return <ScheduleForm zone={user.reminder_timezone} key={m.id} medicine={m} save={save} close={close}/>;

          return <section className="medBox dailyMed" key={m.id}>
            <div className="medHeading">
              <span className="medTime"><Clock3 size={16}/>{m.logged.length} of {m.times.length} logged</span>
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
            <div className="doseList">{m.times.map(time=>{
              const taken = m.logged.includes(time);
              return <div key={time} className="medHeading">
                <strong>{time}</strong>
                <button className={taken ? "medUndo" : "primary"} aria-pressed={taken}
                  aria-label={(taken?"Undo ":"Log ")+m.name+" at "+time}
                  onClick={()=>save("medicines/"+m.id,{day:user.today,time,taken:!taken},"PUT")}>
                  <Check size={17}/>{taken ? "Logged · Undo" : "Mark as taken"}
                </button>
              </div>;
            })}</div>
            <Stock med={m} save={save}/>
            <div className="medActions">
              <button disabled={downloading !== undefined} onClick={()=>download(m.id)}><CalendarPlus size={17}/>{downloading === m.id ? "Preparing calendar…" : "Add to calendar"}</button>
            </div>
            {downloadError === m.id && <p role="alert">Could not download the calendar file. Try again.</p>}
            {downloaded === m.id && <p role="status">Open the .ics file in your calendar and check its alert settings. The file includes up to one year of events. Reimport after changing the schedule or time zone.</p>}
          </section>;
        })}
        <p>Streaks count days with every dose logged through today or yesterday. Only today’s check-ins can be changed.</p>
      </div>
      <MedicineCalendar key={user.today} today={user.today} medicines={meds}/>
    </div> : <p>Your calendar and streaks will appear after you add your first daily medicine.</p>}
    {meds.length > 0 && <MedicineAdherence key={user.today} today={user.today} medicines={meds}/>}
  </div>;
}
