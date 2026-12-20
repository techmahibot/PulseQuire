import { enqueue, internal, queue, sign } from "../reminderQueue";

type Job = { instant:number; signature:string };

export const POST = queue.handleCallback(async ({instant,signature}:Job) => {
  if (!Number.isSafeInteger(instant) || signature !== sign(instant)) throw new Error("Invalid job");
  if (instant > Date.now()/1000 + 1) throw new Error("Not due yet");
  const result = await internal("dispatch", instant);
  if (result.active) await enqueue(instant + 86400);
}, {retry: (_, metadata) => metadata.deliveryCount > 8 ? {acknowledge:true} : {afterSeconds:30}});
