const reportedAt = new Map<string, number>();

export function reportFrontendFailure(kind: "render" | "runtime" | "unhandled_rejection") {
  const now = Date.now();
  if (now - (reportedAt.get(kind) ?? -Infinity) < 60_000) return;
  reportedAt.set(kind, now);
  void fetch("/api/monitoring", {
    method: "POST",
    body: kind,
    credentials: "omit",
    keepalive: true,
    referrerPolicy: "no-referrer",
  }).catch(() => {});
}
