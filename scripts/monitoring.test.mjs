import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../frontend/src/app/api/monitoring/route.ts";

const origin = "https://pulsequire.example";
const request = (body, source = origin) => new Request(origin + "/api/monitoring", {
  method: "POST", body, headers: {origin:source, "sec-fetch-site":"same-origin"},
});

test("records fixed categories and rejects text, large bodies and cross-origin events", async t => {
  const error = t.mock.method(console, "error", () => {});
  assert.equal((await POST(request("render"))).status, 204);
  assert.equal((await POST(request("push_display"))).status, 204);
  assert.equal((await POST(request("private notes"))).status, 400);
  assert.equal((await POST(request("x".repeat(33)))).status, 413);
  assert.equal((await POST(request("runtime", "https://other.example"))).status, 403);
  assert.deepEqual(error.mock.calls.map(call => JSON.parse(call.arguments[0])), [
    {event:"pulsequire.frontend.failure", stage:"render"},
    {event:"pulsequire.notification.failure", stage:"push_display"},
  ]);
});
