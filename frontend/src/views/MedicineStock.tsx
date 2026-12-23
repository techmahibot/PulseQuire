import { useState } from "react";
import { PackagePlus, Plus, X } from "lucide-react";
import { zoneLabel } from "./ReminderTimeZone";
import type { Medicine, Save } from "./client";

export function ScheduleForm({medicine, save, close, zone}: {zone:string; medicine?: Medicine; save:Save; close:()=>void}) {
  const inv = medicine?.inventory;
  const [track,setTrack] = useState(!!inv);
  const [times,setTimes] = useState(medicine?.times ?? [""]);
  const duplicate = new Set(times.filter(Boolean)).size !== times.filter(Boolean).length;
  return <form className="medBox stack" onSubmit={async e => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const sorted = [...times].sort();
    const data = {
      name:fields.get("name"), note:fields.get("note"), time:sorted[0], times:sorted,
      expected_stock:inv?.stock,
      inventory:track ? {stock:Number(fields.get("stock")),units:Number(fields.get("units")),
        threshold:Number(fields.get("threshold")),refill_time:fields.get("refill_time")} : null,
    };
    if (await save(medicine ? "medicines/" + medicine.id : "medicines", data, medicine ? "PATCH" : "POST")) close();
  }}>
    <h2>{medicine ? "Edit schedule" : "Add a daily medicine"}</h2>
    <div className="pair">
      <label>Medicine name<input name="name" defaultValue={medicine?.name} required maxLength={80} placeholder="As prescribed"/></label>
      <label>Note (optional)<input name="note" maxLength={100} defaultValue={medicine?.note} placeholder="Prescription instructions"/></label>
    </div>
    <div className="medHeading"><strong>Daily doses · {zoneLabel(zone)}</strong>
      <button type="button" className="dashLink" disabled={times.length>=8} onClick={()=>setTimes([...times,""])}><Plus size={16}/>Add time</button>
    </div>
    <p>Add up to eight times. Each time has its own check-in.</p>
    <div className="doseInputs">{times.map((time,i)=><div key={i}>
      <label>Dose {i+1}<input type="time" required value={time}
        onChange={e=>setTimes(times.map((t,j)=>i===j?e.target.value:t))}/></label>
      {times.length>1 && <button type="button" aria-label={"Remove dose "+(i+1)}
        onClick={()=>setTimes(times.filter((_,j)=>j!==i))}><X size={17}/></button>}
    </div>)}</div>
    {duplicate && <p role="alert">Choose a different time for each dose.</p>}
    <label className="check"><input type="checkbox" checked={track} onChange={e=>setTrack(e.target.checked)}/>Track stock and refill reminders</label>
    {track && <div className="stockPanel stack">
      <p>Count in whole units, such as tablets. Use the same unit for each dose.</p>
      <div className="pair">
        <label>Units on hand<input name="stock" type="number" min={0} max={1000000} required defaultValue={inv?.stock}/></label>
        <label>Units per dose<input name="units" type="number" min={1} max={1000} required defaultValue={inv?.units ?? 1}/></label>
        <label>Alert at or below<input name="threshold" type="number" min={0} max={1000000} required defaultValue={inv?.threshold ?? 5}/></label>
        <label>Refill reminder time<input name="refill_time" type="time" required defaultValue={inv?.refill_time ?? "09:00"}/></label>
      </div>
      <p>Low stock appears here immediately. Turn on background reminders for a daily alert until you refill.</p>
    </div>}
    {!track && inv && <p>Saving will remove the stock count and refill alert.</p>}
    <div className="actions"><button className="primary" disabled={duplicate}>{medicine ? "Save changes" : "Save medicine"}</button>
      <button type="button" onClick={close}>Cancel</button></div>
  </form>;
}

export function Stock({med, save}:{med:Medicine;save:Save}) {
  const [open,setOpen] = useState(false);
  const [amount,setAmount] = useState("");
  const inv = med.inventory;
  if (!inv) return null;
  const low = inv.stock <= inv.threshold;
  const doses = Math.floor(inv.stock / inv.units);
  return <div className={"stockPanel"+(low?" low":"")}>
    <div className="medHeading">
      <strong>{low ? "Refill due · " : ""}{inv.stock} units left</strong>
      <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}><PackagePlus size={17}/>{open?"Cancel":"Refill"}</button>
    </div>
    <p>{doses} full {doses===1?"dose":"doses"} left · {inv.units} per dose</p>
    {inv.stock < inv.units && <p>Less than one full dose recorded. Check your count and update it with the edit button.</p>}
    <p>Alert at {inv.threshold} or fewer · {inv.refill_time}</p>
    {open && <form className="stack" onSubmit={async e=>{
      e.preventDefault();
      if (await save("medicines/"+med.id+"/refill",{amount:Number(amount), expected_stock:inv.stock})) {
        setOpen(false); setAmount("");
      }
    }}>
      <label>Units to add<input type="number" required min={1} max={1000000-inv.stock} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <button className="primary">Confirm refill{Number(amount)>0 && " · "+(inv.stock+Number(amount))+" total"}</button>
    </form>}
  </div>;
}
