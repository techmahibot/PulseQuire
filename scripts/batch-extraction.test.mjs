import assert from "node:assert/strict";
import test from "node:test";
import { pdfProblem, runReportBatch } from "../frontend/src/views/batchExtraction.ts";

test("validates PDF type and size per file", () => {
  assert.equal(pdfProblem(new File(["%PDF"], "report.PDF"), 4), "");
  assert.match(pdfProblem(new File([""], "empty.pdf"), 4), /empty/);
  assert.match(pdfProblem(new File(["data"], "photo.jpg", {type:"image/jpeg"}), 4), /Only PDFs/);
  assert.match(pdfProblem(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "large.pdf"), 4), /exceeds/);
});

test("processes one PDF at a time and continues after a failed one", async () => {
  const events = [];
  let inFlight = 0;
  await runReportBatch([0, 1, 2], async entry => {
    assert.equal(++inFlight, 1);
    try {
      await Promise.resolve();
      if (entry === 1) throw new Error("Unreadable PDF");
      return entry;
    } finally {
      inFlight--;
    }
  }, (entry, state) => events.push([entry, state.status]), new AbortController().signal);
  assert.deepEqual(events, [[0,"reading"],[0,"ready"],[1,"reading"],[1,"failed"],[2,"reading"],[2,"ready"]]);
});

test("leaving a batch prevents later files from being submitted", async () => {
  const controller = new AbortController();
  const events = [];
  await runReportBatch([0, 1], async entry => { controller.abort(); return entry; },
    (entry, state) => events.push([entry, state.status]), controller.signal);
  assert.deepEqual(events, [[0,"reading"]]);
});
