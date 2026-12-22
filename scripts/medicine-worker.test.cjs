const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

const worker = readFileSync(require.resolve("../frontend/public/medicine-worker.js"), "utf8");

function loadWorker(clients) {
  const handlers = {};
  const self = { clients, addEventListener(name, fn) { handlers[name] = fn; } };
  runInNewContext(worker, { self, URL });
  return async () => {
    let closed = false;
    let work;
    handlers.notificationclick({
      notification: { close() { closed = true; } },
      waitUntil(promise) { work = promise; },
    });
    await work;
    assert.equal(closed, true);
  };
}

test("tapping a notification with no app window opens Medicines", async () => {
  const opened = [];
  const tap = loadWorker({
    matchAll: async () => [],
    openWindow: async url => opened.push(url),
  });
  await tap();
  assert.deepEqual(opened, ["/?view=medicines"]);
});

test("tapping a notification focuses the dashboard and requests Medicines", async () => {
  const events = [];
  const tap = loadWorker({
    matchAll: async () => [
      { url: "https://example.test/privacy" },
      { url: "https://example.test/", focus: async () => events.push("focus"),
        postMessage: message => events.push(message) },
    ],
  });
  await tap();
  assert.deepEqual(events, ["focus", "open-medicines"]);
});
