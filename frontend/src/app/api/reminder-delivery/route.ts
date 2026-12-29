import { enqueue, internal, queue, sign } from "../reminderQueue";

type Job = ({ instant:number } | { ticket:string }) & { signature:string };

export const POST = queue.handleCallback(async (job:Job) => {
  if ("ticket" in job) {
    if (job.signature !== sign("test-" + job.ticket)) throw new Error("Invalid check");
    await internal("test-delivery", {ticket:job.ticket});
    return;
  }
  const {instant, signature} = job;
  if (!Number.isSafeInteger(instant) || signature !== sign(instant)) throw new Error("Invalid job");
  if (instant > Date.now()/1000 + 1) throw new Error("Not due yet");
  const result = await internal("dispatch", {instant});
  for (const next of result.next) await enqueue(next);
}, {retry: (_, metadata) => {
  if (metadata.deliveryCount <= 8) return {afterSeconds:30};
  console.error(JSON.stringify({event:"pulsequire.notification.failure", stage:"queue_retries_exhausted"}));
  return {acknowledge:true};
}});
