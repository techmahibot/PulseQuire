const events = new Set(["render", "runtime", "unhandled_rejection", "push_display"]);

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (request.headers.get("origin") !== new URL(request.url).origin
      || request.headers.get("sec-fetch-site") !== "same-origin") {
    return new Response(null, {status:403, headers});
  }

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, {status:400, headers});
  const decoder = new TextDecoder();
  let size = 0;
  let kind = "";
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32) {
      await reader.cancel();
      return new Response(null, {status:413, headers});
    }
    kind += decoder.decode(value, {stream:true});
  }
  kind += decoder.decode();
  if (!events.has(kind)) return new Response(null, {status:400, headers});

  console.error(JSON.stringify({
    event: kind === "push_display" ? "pulsequire.notification.failure" : "pulsequire.frontend.failure",
    stage: kind,
  }));
  return new Response(null, {status:204, headers});
}
