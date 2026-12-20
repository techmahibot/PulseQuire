import { QueueClient } from "@vercel/queue";
import { createHmac } from "node:crypto";

export const queue = new QueueClient();
export const sign = (instant:number) =>
  createHmac("sha256", process.env.CRON_SECRET!).update(String(instant)).digest("hex");

export async function enqueue(instant:number) {
  await queue.send("medicine-reminders", {instant, signature:sign(instant)}, {
    delaySeconds: Math.max(0, instant - Math.floor(Date.now()/1000)),
    retentionSeconds: 2 * 86400,
    idempotencyKey: "slot-" + instant,
  });
}

export async function internal(path:string, instant?:number) {
  const response = await fetch(new URL("/api/v1/push/" + path, process.env.MEDIBRIDGE_WEB_ORIGIN), {
    headers:{Authorization:"Bearer " + process.env.CRON_SECRET, "Content-Type":"application/json"},
    cache:"no-store", redirect:"error", method:instant ? "POST" : "GET",
    body:instant ? JSON.stringify({instant}) : undefined,
  });
  if (!response.ok) throw new Error("Reminder service unavailable");
  return response.json();
}
