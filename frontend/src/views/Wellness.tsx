import { useState } from "react";
import { Check, Flame, Plus, Trash2 } from "lucide-react";
import { EmailVerification } from "./EmailAccount";
import { FamilySharing } from "./FamilySharing";
import { Family } from "./Family";
import { request, type Account, type Save } from "./client";

type Props = {user:Account;save:Save};

function RecoveryCode() {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return <form className="stack panel" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    try {
      const response = await request<{ code: string }>("recovery/code", { password: data.get("password") });
      setCode(response.code);
      form.reset();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }}>
    <h2>Account recovery</h2>
    <p>Generate a one-time code in case you forget your password. A new code replaces the previous one. Save it somewhere only you can access.</p>
    <label>Current password<input name="password" type="password" required minLength={8} maxLength={128} autoComplete="current-password" /></label>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? "Generating…" : "Generate recovery code"}</button>
    {code && <div className="stack" role="status">
      <label>Your recovery code<input readOnly value={code} onFocus={event => event.target.select()} spellCheck={false} /></label>
      <p>Copy this code before leaving the page. It’s shown here once.</p>
    </div>}
  </form>;
}

function AccountData({ save }: { save: Save }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");

  async function download() {
    setBusy(true);
    setError("");
    try {
      const data = await request<object>("account/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "medibridge-export.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel stack" aria-labelledby="account-data">
    <h2 id="account-data">Your data</h2>
    <p>Download your profile, reports, and complete medicine check-in history as JSON. The downloaded file contains your information.</p>
    <button disabled={busy} onClick={download}>{busy ? "Preparing export…" : "Download my data"}</button>
    {error && <p role="alert">{error}</p>}
    <details>
      <summary>Delete account</summary>
      <form className="stack deleteAccount" onSubmit={event => {
        event.preventDefault();
        if (confirmation !== "DELETE") return;
        const data = new FormData(event.currentTarget);
        void save("account", { password: data.get("password") }, "DELETE");
      }}>
        <p>This permanently removes your MediBridge account, reports, medicine history and recovery code.</p>
        <label>Password for deletion<input name="password" type="password" required minLength={8} maxLength={128} autoComplete="current-password" /></label>
        <label>Type DELETE to confirm<input value={confirmation} onChange={event => setConfirmation(event.target.value)} required autoComplete="off" /></label>
        <button className="deleteButton" disabled={confirmation !== "DELETE"}>Permanently delete account</button>
      </form>
    </details>
  </section>;
}

export function Profile({user,save,emailAvailable}:Props & {emailAvailable:boolean}) {
  const [editing,setEditing] = useState(false);
  return <div className="stack left">
    <h1>Your profile</h1>
    <form className="stack panel" onSubmit={async event=>{
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const saved = await save("profile",{name:data.get("name"),birthday:data.get("birthday") || null},"PUT");
      if (saved) setEditing(false);
    }}>
      <label>Full name<input name="name" defaultValue={user.name} required maxLength={80} onChange={()=>setEditing(true)}/></label>
      <label>Email address<input value={user.email} readOnly /></label>
      <label>Date of birth (optional)<input type="date" name="birthday" max={user.today} defaultValue={user.birthday || ""} onChange={()=>setEditing(true)}/></label>
      <button className="primary" disabled={!editing}>Save details</button>
      <p>Saved profile · {user.name} · {user.birthday || "Birth date unset"}</p>
    </form>
    <Family members={user.family} reports={user.reports} save={save} />
    <FamilySharing members={user.family} verified={user.email_verified} />
    <EmailVerification verified={user.email_verified} available={emailAvailable} />
    <RecoveryCode />
    <AccountData save={save} />
  </div>;
}

export function Medicines({user,save}:Props) {
  const [adding,setAdding] = useState(!user.medicines.length);
  const week = Array.from({length:7},(_,i)=>{
    const day = new Date(user.today+"T00:00:00Z");
    day.setUTCDate(day.getUTCDate()-6+i);
    return day.toISOString().slice(0,10);
  });
  return <div className="left stack">
    <div className="row"><h1>Medicines</h1>
      {!adding && <button className="primary" onClick={()=>setAdding(true)}><Plus/>Add medicine</button>}
    </div>
    <p>Log one daily check-in per medicine. A streak counts consecutive days logged through today or yesterday. Times use IST.</p>
    {adding && <form className="stack panel" onSubmit={async event=>{
      event.preventDefault();
      const form = event.currentTarget;
      const saved = await save("medicines",Object.fromEntries(new FormData(form)));
      if (!saved) return;
      form.reset();
      setAdding(false);
    }}>
      <div className="pair">
        <label>Medicine name<input name="name" required maxLength={80} placeholder="As prescribed" /></label>
        <label>Daily time (IST)<input type="time" required name="time"/></label>
      </div>
      <label>Note (optional)<input name="note" maxLength={100} placeholder="Instructions from your prescription"/></label>
      <div className="actions"><button className="primary">Save medicine</button><button type="button" onClick={()=>setAdding(false)}>Cancel</button></div>
    </form>}
    {user.medicines.slice().sort((a,b)=>a.time.localeCompare(b.time)).map(med=>{
      const taken = med.days.includes(user.today);
      return <section className="panel stack" key={med.id}>
        <div className="row"><h2>{med.name} · {med.time}</h2>
          <strong className="flame"><Flame size={18}/>{med.streak} day streak</strong>
        </div>
        {med.note && <p>{med.note}</p>}
        <div className="week">{week.map(day=><span key={day} className={med.days.includes(day)?"logged":""}>
          {day.slice(8)}/{day.slice(5,7)}{med.days.includes(day) ? <Check aria-label="Logged" size={18}/> : "–"}
        </span>)}</div>
        <div className="row">
          <button className={taken ? "undo" : "primary"} onClick={()=>save("medicines/"+med.id,{day:user.today,taken:!taken},"PUT")}>
            <Check/>{taken ? "Logged today · Undo" : "Mark as taken"}
          </button>
          <button aria-label={"Remove "+med.name} onClick={()=>{
            if(confirm("Delete this medicine and its log history?")) save("records/"+med.id,{},"DELETE");
          }}><Trash2 size={18}/></button>
        </div>
      </section>;
    })}
  </div>;
}
