import assert from "node:assert/strict";
import test from "node:test";
import { adherence, nextPeriod, periodStart } from "../frontend/src/views/adherence.ts";

test("uses the schedule effective on each day and excludes today from the rate", () => {
  const medicine = {
    id: 1, name: "Sample", started: "2026-02-27", times: ["08:00", "16:00"],
    logged: [], days: ["2026-02-27"],
    checks: {
      "2026-02-27": { times: ["08:00"], logged: ["08:00"] },
      "2026-03-01": { times: ["08:00", "16:00"], logged: ["08:00"] },
    },
  };
  const result = adherence([medicine], "2026-03-02", "2026-02-26", "2026-03-05");
  assert.deepEqual(result.dates.map(({scheduled, logged}) => [scheduled, logged]),
    [[0, 0], [1, 1], [1, 0], [2, 1], [2, 0]]);
  assert.equal(result.scheduled, 4);
  assert.equal(result.logged, 2);
  assert.equal(result.unknown, false);
});

test("keeps legacy completions visible without estimating a dose count", () => {
  const medicine = {
    id: 1, name: "Sample", started: "", times: ["08:00"], logged: [],
    days: ["2026-02-27"], checks: {},
  };
  const result = adherence([medicine], "2026-03-02", "2026-02-26", "2026-03-05");
  assert.equal(result.dates[0].unknown, 0);
  assert.equal(result.dates[1].details[0].complete, true);
  assert.equal(result.dates[1].details[0].scheduled, null);
  assert.equal(result.scheduled, 0);
  assert.equal(result.unknown, true);
});

test("keeps an active medicine on today's local date after a westward timezone change", () => {
  const medicine = {
    id: 1, name: "Sample", started: "2026-03-02", times: ["08:00"], logged: [],
    days: [], checks: {"2026-03-02": {times: ["08:00"], logged: []}},
  };
  const result = adherence([medicine], "2026-03-01", "2026-02-28", "2026-03-05");
  assert.deepEqual(result.dates.map(date => date.scheduled), [0, 1]);
});

test("navigates Monday-start weeks and calendar months across boundaries", () => {
  assert.equal(periodStart("2026-01-01", "week"), "2025-12-29");
  assert.equal(nextPeriod("2025-12-29", "week", 1), "2026-01-05");
  assert.equal(nextPeriod("2026-01-01", "month", -1), "2025-12-01");
  assert.equal(nextPeriod("2028-02-01", "month", 1), "2028-03-01");
});
