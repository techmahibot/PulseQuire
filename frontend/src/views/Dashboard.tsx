import { useState } from "react";
import {
  ArrowDownUp, CalendarDays, ChartLine, Check, ChevronRight, FileText, Pill, Users, Upload,
} from "lucide-react";
import { ReportSnapshot } from "./ReportSnapshot";
import type { Account, Save } from "./client";
import type { Screen } from "./Workspace";

const reportDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

function CheckInWeek({user}: {user: Account}) {
  const [selected, setSelected] = useState(user.today);
  const dates = Array.from({length: 7}, (_, i) => {
    const day = new Date(user.today);
    day.setUTCDate(day.getUTCDate() - 6 + i);
    return day.toISOString().slice(0, 10);
  });
  const logged = user.medicines.filter(m => m.days.includes(selected));
  return <div className="checkWeek">
    <div role="group" aria-label="Medicine logs for the last seven days">
      {dates.map(day => {
        const count = user.medicines.filter(m => m.days.includes(day)).length;
        return <button key={day} aria-pressed={selected === day} onClick={() => setSelected(day)}
          aria-label={reportDate.format(new Date(day)) + ", " + count + " logged"}>
          {new Date(day).toLocaleDateString("en-GB", {weekday:"short",timeZone:"UTC"})}
          <strong>{count || "–"}</strong>
        </button>;
      })}
    </div>
    <small role="status">{selected === user.today ? "Today" : reportDate.format(new Date(selected))} · {logged.length ? logged.map(m => m.name).join(", ") : "No check-ins recorded"}</small>
  </div>;
}

export function Dashboard({ user, go, openReport, openSamples, save }: {
  user: Account; go: (screen: Screen, reportId?: number) => void; openReport: (id: number) => void;
  openSamples: () => void; save: Save;
}) {
  const [selected, setSelected] = useState(user.reports[0]?.id);
  const taken = user.medicines.filter(med => med.days.includes(user.today)).length;
  const todayDisplay = new Intl.DateTimeFormat("en-IN", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  }).format(new Date(user.today));
  const medicineList = [...user.medicines].sort((a, b) =>
    Number(a.days.includes(user.today)) - Number(b.days.includes(user.today)) || a.time.localeCompare(b.time),
  );
  const tools = [
    { label: "Compare reports", icon: ArrowDownUp, screen: "Compare" },
    { label: "View trends", icon: ChartLine, screen: "Trends" },
    { label: "Family profiles", icon: Users, screen: "Profile" },
  ] as const;

  return <div className="dashboard">
    <div className="dashWelcome">
      <div>
        <p className="dashboardDate"><CalendarDays aria-hidden="true" size={16} />{todayDisplay}</p>
        <h1>Welcome, {user.name.trim().split(/\s+/)[0]}</h1>
      </div>
      <button className="primary" onClick={() => go("Upload")}><Upload size={18} />Upload report</button>
    </div>
    <div className="dashboardColumns">
      <ReportSnapshot user={user} selected={selected} setSelected={setSelected} openReport={openReport} openSamples={openSamples}/>
      <section className="dashCard" aria-labelledby="dashboard-medicines">
        <div className="dashCardHead"><h2 id="dashboard-medicines">Today’s medicines</h2>
          <button className="dashLink" onClick={() => go("Medicines")}>Manage</button>
        </div>
        {medicineList.length ? <>
          <div className="medProgress">
            <span>{taken} of {medicineList.length} logged</span>
            <progress aria-label="Medicines logged today" value={taken} max={medicineList.length} />
          </div>
          <ul className="dashboardList">
            {medicineList.slice(0, 4).map(medicine => {
              const checked = medicine.days.includes(user.today);
              return <li className="quickMedicine" key={medicine.id}>
                <div><strong>{medicine.name}</strong><small>{clock.format(new Date(user.today + "T" + medicine.time + ":00Z"))} IST{medicine.streak > 0 && " · " + medicine.streak + " day streak"}</small></div>
                <button className={checked ? "checkIn isTaken" : "checkIn"} aria-pressed={checked}
                  aria-label={checked ? "Undo check-in for " + medicine.name : "Mark " + medicine.name + " as taken"}
                  onClick={() => { void save("medicines/" + medicine.id, { day: user.today, taken: !checked }, "PUT"); }}>
                  <Check size={17} aria-hidden="true" />{checked ? "Logged" : "Log taken"}
                </button>
              </li>;
            })}
          </ul>
          <CheckInWeek user={user} key={user.today}/>
        </> : <div className="dashEmpty">
          <Pill size={32} aria-hidden="true"/>
          <p>Add a medicine to log it here each day and track your streak.</p>
          <button className="dashLink" onClick={() => go("Medicines")}>Add a medicine</button>
        </div>}
      </section>
    </div>
    <div className="dashTools">
      {tools.map(({label,icon: Icon,screen}) => <button key={screen} onClick={() => go(screen, screen === "Profile" ? undefined : selected)}>
        <Icon size={20}/>{label}<ChevronRight size={16}/>
      </button>)}
    </div>
      <section className="dashCard" aria-labelledby="recent-report-title">
        <div className="dashCardHead"><h2 id="recent-report-title">Recent reports</h2>
          <button className="dashLink" onClick={() => go("Reports")}>All reports ({user.reports.length})</button>
        </div>
        {user.reports.length ? <ul className="dashboardList">
          {user.reports.slice(0, 4).map(report => {
            const person = user.family.find(member => member.id === report.family_id)?.name;
            return <li key={report.id}>
              <button className="reportListItem" onClick={() => openReport(report.id)}>
                <FileText className="reportListIcon" size={18} aria-hidden="true" />
                <span><strong>{report.title}</strong><small>{reportDate.format(new Date(report.date))}
                  {person ? " · " + person : ""} · {report.rows.length} {report.rows.length === 1 ? "reading" : "readings"}</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </li>;
          })}
        </ul> : <div className="dashEmpty">
          <p>No saved reports yet.</p>
          <button className="dashLink" onClick={openSamples}>Browse sample reports</button>
        </div>}
      </section>

  </div>;
}
