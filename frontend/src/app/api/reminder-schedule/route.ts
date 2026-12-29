import { enqueue, enqueueCheck, internal } from "../reminderQueue";

async function schedule(request:Request) {
  try {
    if (!process.env.CRON_SECRET || request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET) {
      return new Response(null, {status:403});
    }
    const {slots, ticket} = request.method === "GET" ? await internal("schedule") : await request.json();
    if (typeof ticket === "string" && /^[a-f0-9]{32}$/.test(ticket)) {
      await enqueueCheck(ticket);
      return Response.json({scheduled:1});
    }
    if (!Array.isArray(slots) || !slots.every(instant => Number.isSafeInteger(instant) && instant > 0 && instant < 4102444800)) {
      return new Response(null,{status:400});
    }
    for (const instant of slots) await enqueue(instant);
    return Response.json({scheduled:slots.length});
  } catch {
    console.error(JSON.stringify({event:"pulsequire.notification.failure", stage:"queue_schedule"}));
    return new Response(null, {status:503});
  }
}

// Daily repair pass, plus immediate updates from the authenticated schedule service.
export const GET = schedule;
export const POST = schedule;
