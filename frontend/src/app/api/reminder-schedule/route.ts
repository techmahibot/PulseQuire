import { enqueue, enqueueCheck, internal } from "../reminderQueue";

async function schedule(request:Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET) {
    return new Response(null, {status:403});
  }
  const {slots, ticket} = request.method === "GET" ? await internal("schedule") : await request.json();
  if (typeof ticket === "string" && /^[a-f0-9]{32}$/.test(ticket)) {
    await enqueueCheck(ticket);
    return Response.json({scheduled:1});
  }
  if (!Array.isArray(slots) || !slots.every(s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s))) {
    return new Response(null,{status:400});
  }
  const now = new Date();
  const today = now.toLocaleDateString("sv-SE", {timeZone:"Asia/Kolkata"});
  for (const slot of slots) {
    const instant = Date.parse(today + "T" + slot + ":00+05:30") / 1000;
    await enqueue(instant + (instant*1000 < now.getTime() ? 86400 : 0));
  }
  return Response.json({scheduled:slots.length});
}

// Daily repair pass, plus immediate updates from the authenticated schedule service.
export const GET = schedule;
export const POST = schedule;
