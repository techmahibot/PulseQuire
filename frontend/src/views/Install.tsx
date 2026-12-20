"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Download } from "lucide-react";

type Prompt = Event & { prompt: () => Promise<{ outcome: string }> };
const InstallContext = createContext<{installed:boolean; offer?:Prompt; clear:()=>void}>({
  installed:false, clear:()=>{}
});

export function InstallProvider({children}:{children:ReactNode}) {
  const [installed,setInstalled] = useState(false);
  const [offer,setOffer] = useState<Prompt>();
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/medicine-worker.js", {updateViaCache:"none"}).catch(()=>{});
    }
    const standalone = matchMedia("(display-mode: standalone)");
    const sync = () => setInstalled(standalone.matches || !!(navigator as Navigator & {standalone?:boolean}).standalone);
    const onPrompt = (e:Event) => { e.preventDefault(); setOffer(e as Prompt); };
    const finish = () => { setInstalled(true); setOffer(undefined); };
    sync();
    standalone.addEventListener("change",sync);
    window.addEventListener("beforeinstallprompt",onPrompt);
    window.addEventListener("appinstalled",finish);
    return () => {
      standalone.removeEventListener("change",sync);
      window.removeEventListener("beforeinstallprompt",onPrompt);
      window.removeEventListener("appinstalled",finish);
    };
  },[]);
  return <InstallContext.Provider value={{installed,offer,clear:()=>setOffer(undefined)}}>{children}</InstallContext.Provider>;
}

export function Install() {
  const {installed,offer,clear} = useContext(InstallContext);
  const [help,setHelp] = useState(false);
  if (installed) return null;
  return <div className="installApp">
    <button type="button" onClick={async()=>{
      if (!offer) return setHelp(!help);
      try { const result = await offer.prompt(); setHelp(result.outcome !== "accepted"); }
      catch { setHelp(true); }
      finally { clear(); }
    }}><Download size={17}/>Install PulseQuire</button>
    {help && <div role="status">
      <p><b>iPhone or iPad</b> · Open in Safari, tap Share, then Add to Home Screen. Enable Open as Web App if shown.</p>
      <p><b>Android or desktop</b> · Open the browser menu and choose Install app or Add to Home screen if available.</p>
    </div>}
  </div>;
}
