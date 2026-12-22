import { ThemeProvider } from "../views/Theme";
import { InstallProvider } from "../views/Install";
import "@fontsource-variable/inter/index.css";
import "./globals.css";
import "./account.css";
import "./workspace.css";
import "./digest.css";
import "./theme.css";
import type { ReactNode } from "react";

export const viewport = { themeColor: "#103f35", viewportFit: "cover" };

export const metadata = { title: "PulseQuire | Personal health dashboard",
  manifest: "/manifest.webmanifest", icons: { apple: "/bridge-180.png" },
  appleWebApp: { capable: true, title: "PulseQuire", statusBarStyle: "default" },
  description: "Review lab PDFs, check readings against printed ranges and compare reports over time. Explore a sample in English or Hindi.",
};

export default function Layout({ children }: { children: ReactNode }) {
  // Resolve the palette before the first paint, including when storage is blocked.
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{__html: `(function(){
      var root=document.documentElement, mode="system";
      try { mode=localStorage.getItem("pulsequire-theme") || mode; } catch {}
      root.dataset.preference=mode;
      root.dataset.theme=mode==="dark" || (mode!=="light" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
    })()`}}/></head>
    <body><ThemeProvider><InstallProvider>{children}</InstallProvider></ThemeProvider></body>
  </html>;
}
