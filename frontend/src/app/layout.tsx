import { InstallProvider } from "../views/Install";
import "@fontsource-variable/inter/index.css";
import "./globals.css";
import "./account.css";
import "./workspace.css";
import "./digest.css";
import type { ReactNode } from "react";

export const viewport = { themeColor: "#103f35", viewportFit: "cover" };

export const metadata = { title: "PulseQuire | Personal health dashboard",
  manifest: "/manifest.webmanifest", icons: { apple: "/bridge-180.png" },
  appleWebApp: { capable: true, title: "PulseQuire", statusBarStyle: "default" },
  description: "Review lab PDFs, check readings against printed ranges and compare reports over time. Explore a sample in English or Hindi.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><InstallProvider>{children}</InstallProvider></body></html>;
}
