"use client";

import { useEffect } from "react";
import { reportFrontendFailure } from "../views/reportFailure";

export default function ErrorPage({error, reset}: {error: Error; reset: () => void}) {
  useEffect(() => {
    reportFrontendFailure("render");
  }, [error]);

  return <main className="panel stack">
    <h1>Something went wrong</h1>
    <p>Try again to reload this part of PulseQuire.</p>
    <button type="button" className="primary" onClick={reset}>Try again</button>
    <button type="button" onClick={() => window.location.assign("/")}>Back to PulseQuire</button>
  </main>;
}
