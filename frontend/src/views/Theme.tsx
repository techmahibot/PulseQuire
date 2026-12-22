"use client";

import { Check, ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

const choices = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;
type Mode = typeof choices[number]["value"];
const key = "pulsequire-theme";
const Theme = createContext<{mode:Mode; choose:(mode:Mode)=>void}>({mode:"system",choose:()=>{}});

export function ThemeProvider({children}:{children:ReactNode}) {
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const root = document.documentElement;
    function apply() {
      const choice = choices.find(c=>c.value === root.dataset.preference)?.value ?? "system";
      const dark = choice === "dark" || (choice === "system" && media.matches);
      root.dataset.theme = dark ? "dark" : "light";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#101f23" : "#103f35");
      setMode(choice);
    }
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return;
      root.dataset.preference = event.newValue ?? "system";
      apply();
    }
    apply();
    media.addEventListener("change", apply);
    window.addEventListener("storage", sync);
    window.addEventListener("themechange", apply);
    return () => {
      media.removeEventListener("change", apply);
      window.removeEventListener("storage", sync);
      window.removeEventListener("themechange", apply);
    };
  }, []);
  function choose(value:Mode) {
    try { localStorage.setItem(key, value); } catch { /* Still switch in this tab. */ }
    document.documentElement.dataset.preference = value;
    window.dispatchEvent(new Event("themechange"));
  }
  return <Theme.Provider value={{mode, choose}}>{children}</Theme.Provider>;
}

export function ThemePicker() {
  const {mode, choose} = useContext(Theme);
  const root = useRef<HTMLDetailsElement>(null);
  const current = choices.find(c => c.value === mode)!;
  function close() {
    root.current?.removeAttribute("open");
    root.current?.querySelector("summary")?.focus();
  }
  useEffect(() => {
    function outside(e:PointerEvent) {
      if (!root.current?.contains(e.target as Node)) root.current?.removeAttribute("open");
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return <details className="themePicker" ref={root}
    onBlur={e=>{if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open=false;}}
    onKeyDown={e=>{if (e.key === "Escape") close();}}>
    <summary aria-label={"Appearance, " + current.label} title="Change appearance">
      <current.icon size={18}/><span>{current.label}</span><ChevronDown size={14}/>
    </summary>
    <div className="themeOptions" role="group" aria-label="Appearance">
      <strong>Appearance</strong>
      {choices.map(({value,label,icon:Icon}) =>
        <button type="button" key={value} aria-pressed={value===mode} onClick={()=>{choose(value);close();}}>
          <Icon size={18}/>{label}{value===mode && <Check size={17}/>}
        </button>)}
      <small>System follows your device.</small>
    </div>
  </details>;
}
