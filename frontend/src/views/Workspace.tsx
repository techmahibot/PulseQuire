import { ThemePicker } from "./Theme";
import {
  Activity, Apple, ArrowDownUp, ChartLine, ChevronRight, FileText, House, LogOut, Menu, Pill, Search, Upload, UserRound, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Account, Report } from "./client";

const destinations = [
  { name: "Overview", icon: House },
  { name: "Reports", icon: FileText },
  { name: "Medicines", icon: Pill },
  { name: "Compare", icon: ArrowDownUp },
  { name: "Trends", icon: ChartLine },
  { name: "Food assistant", icon: Apple },
  { name: "Profile", icon: UserRound },
] as const;

export type Screen = (typeof destinations)[number]["name"] | "Upload";

export function Workspace({ user, screen, navigate, openReport, signOut, busy, children }: {
  user: Account; screen: Screen; navigate: (screen: Screen) => void;
  openReport: (id: number) => void; signOut: () => void; busy: boolean; children: ReactNode;
}) {
  const search = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const mobile = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const selected = screen === "Upload" ? "Reports" : screen;
  const term = query.trim().toLowerCase();
  const places = destinations.filter(item => item.name.toLowerCase().includes(term));
  const reports = user.reports.filter(report => reportMatches(report, term)).slice(0, 5);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!search.current?.open && !mobile.current?.open) {
          search.current?.showModal();
          searchInput.current?.focus();
        }
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function go(destination: Screen) {
    search.current?.close();
    mobile.current?.close();
    navigate(destination);
    requestAnimationFrame(() => document.getElementById("workspace-content")?.focus({ preventScroll: true }));
  }

  function report(id: number) {
    search.current?.close();
    openReport(id);
  }

  return <div className="appShell">
    <a className="skipLink" href="#workspace-content">Skip to content</a>
    <aside className="appSidebar">
      <button className="brand appBrand" onClick={() => go("Overview")} aria-label="PulseQuire overview"><Activity aria-hidden="true" />PulseQuire</button>
      <button className="primary sidebarUpload" onClick={() => go("Upload")}><Upload size={18} />Upload report</button>
      <nav className="desktopNav" aria-label="Main navigation">
        {destinations.map(({name, icon: Icon}) =>
          <button key={name} aria-current={selected === name ? "page" : undefined} onClick={() => go(name)}>
            <Icon size={19} aria-hidden="true" />{name}
            {selected === name && <ChevronRight className="navChevron" size={16} aria-hidden="true" />}
          </button>)}
      </nav>
      <div className="sidebarAccount">
        <button className="accountLink" onClick={() => go("Profile")}>
          <span className="workspaceAvatar" aria-hidden="true">{user.name.slice(0, 1).toUpperCase()}</span>
          <span><b>{user.name}</b><small>Account settings</small></span>
        </button>
        <button className="iconButton" aria-label="Sign out" onClick={signOut} disabled={busy}><LogOut size={18} /></button>
      </div>
    </aside>
    <div className="appContent">
      <header className="appTopbar">
        <div className="topInner">
          <button className="brand mobileBrand" onClick={() => go("Overview")} aria-label="PulseQuire overview"><Activity aria-hidden="true" />PulseQuire</button>
          <span className="workspaceLocation">{screen === "Upload" ? "Reports / Upload" : screen}</span>
          <button className="searchTrigger" onClick={() => { search.current?.showModal(); searchInput.current?.focus(); }} aria-label="Search PulseQuire">
            <Search size={18} aria-hidden="true" /><span>Search workspace</span><kbd>⌘ / Ctrl K</kbd>
          </button>
          <ThemePicker/>
          <button className="workspaceAvatar mobileAvatar" aria-label="Profile" onClick={() => go("Profile")}>{user.name.slice(0, 1).toUpperCase()}</button>
        </div>
      </header>
      <main id="workspace-content" className="workspaceMain appMain" tabIndex={-1}>{children}</main>
    </div>
    <nav className="mobileNav" aria-label="Main navigation">
      {destinations.slice(0, 3).map(({name, icon: Icon}) =>
        <button key={name} aria-current={selected === name ? "page" : undefined} onClick={() => go(name)}>
          <Icon size={19} aria-hidden="true" />{name}
        </button>)}
      <button onClick={() => mobile.current?.showModal()} aria-haspopup="dialog" aria-current={
        destinations.slice(3).some(item => item.name === selected) ? "page" : undefined
      }><Menu size={19} aria-hidden="true" />More</button>
    </nav>
    <dialog ref={mobile} className="workspaceDialog mobileSheet" aria-labelledby="mobile-menu-title">
      <div className="dialogHead"><h2 id="mobile-menu-title">More tools</h2>
        <button className="iconButton" aria-label="Close menu" onClick={() => mobile.current?.close()}><X size={20} /></button>
      </div>
      {destinations.slice(3).map(({name, icon: Icon}) =>
        <button key={name} aria-current={selected === name ? "page" : undefined} onClick={() => go(name)}>
          <Icon size={19} aria-hidden="true" />{name}<ChevronRight size={16} aria-hidden="true" />
        </button>)}
      <button disabled={busy} onClick={() => { mobile.current?.close(); signOut(); }}><LogOut size={18} />Sign out</button>
    </dialog>
    <dialog ref={search} className="workspaceDialog searchDialog" aria-labelledby="workspace-search-title" onClose={() => setQuery("")}>
      <div className="dialogHead"><h2 id="workspace-search-title">Search PulseQuire</h2>
        <button className="iconButton" aria-label="Close search" onClick={() => search.current?.close()}><X size={20} /></button>
      </div>
      <form onSubmit={event => {
        event.preventDefault();
        if (term && reports.length === 1 && !places.length) report(reports[0].id);
        else if (term && places.length === 1 && !reports.length) go(places[0].name);
      }}>
        <label className="visuallyHidden" htmlFor="workspace-query">Find a report or section</label>
        <input ref={searchInput} id="workspace-query" placeholder="Find a report or section" value={query} onChange={event => setQuery(event.target.value)} autoFocus />
      </form>
      <div className="searchResults">
        {places.length > 0 && <h3>Sections</h3>}
        {places.map(({name, icon: Icon}) => <button key={name} onClick={() => go(name)}><Icon size={18} />{name}<ChevronRight size={16} /></button>)}
        {reports.length > 0 && <h3>{term ? "Matching reports" : "Recent reports"}</h3>}
        {reports.map(item => <button key={item.id} onClick={() => report(item.id)}><FileText size={18} />
          <span>{item.title}<small>{item.date}</small></span><ChevronRight size={16} />
        </button>)}
        {!places.length && !reports.length && <p role="status">No matches. Try a report name or test name.</p>}
      </div>
    </dialog>
  </div>;
}

export function reportMatches(report: Report, query: string) {
  return report.title.toLowerCase().includes(query) || report.date.includes(query) ||
    report.rows.some(row => row.name.toLowerCase().includes(query));
}
