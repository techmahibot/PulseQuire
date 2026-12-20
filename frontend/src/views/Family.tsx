import { Fragment, useState, type ReactNode } from "react";
import type { Account, FamilyMember, Report, Save } from "./client";

export function Family({ members, reports, save }: {
  members: FamilyMember[]; reports: Report[]; save: Save;
}) {
  return <section className="stack panel" aria-labelledby="family-title">
    <h2 id="family-title">Family profiles</h2>
    <p>Use a fictional name to organize reports for another person within your account.</p>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      if (await save("family", { name: fields.get("name") })) form.reset();
    }}>
      <label>Family profile name<input name="name" required maxLength={80} /></label>
      <button className="primary">Add family profile</button>
    </form>
    {members.map(member => {
      const count = reports.filter(report => report.family_id === member.id).length;
      return <div className="readingResult" key={member.id}>
        <strong>{member.name}</strong>
        {count ? <small>{count} saved {count === 1 ? "report" : "reports"} · Delete the reports to remove this profile</small> :
          <button className="deleteButton" onClick={() => {
            if (confirm("Remove this empty family profile?")) void save("family/" + member.id, {}, "DELETE");
          }}>Remove profile</button>}
      </div>;
    })}
  </section>;
}

export function PatientReports({ user, render, initialReport }: { user: Account; initialReport?: number; render: (reports: Report[]) => ReactNode }) {
  const [selected, setSelected] = useState(() => String(user.reports.find(r => r.id === initialReport)?.family_id ?? ""));
  const familyId = selected ? Number(selected) : null;
  return <>
    {user.family.length > 0 && <label className="patientFilter">Person<select value={selected}
      onChange={event => setSelected(event.target.value)}>
      <option value="">Me</option>
      {user.family.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select></label>}
    <Fragment key={selected}>{render(user.reports.filter(report => (report.family_id ?? null) === familyId))}</Fragment>
  </>;
}
