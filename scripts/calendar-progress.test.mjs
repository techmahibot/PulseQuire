import test from "node:test";
import assert from "node:assert/strict";
import { calendarProgress } from "../frontend/src/views/calendarProgress.ts";

const today = "2026-12-22";
const past = "2026-12-21";
const medicine = { times: ["08:00", "20:00"], logged: ["08:00"], days: [], checks: {} };

test("one logged dose appears as partial progress", () => {
  assert.deepEqual(calendarProgress([medicine], today, today), { state: "some", label: "1 of 2 doses logged" });
});

test("a historical schedule survives changes to today's times", () => {
  const saved = { ...medicine, days: [past], checks: { [past]: { times: ["09:00"], logged: ["09:00"] } } };
  assert.deepEqual(calendarProgress([saved], past, today), { state: "full", label: "1 of 1 dose logged" });
});

test("missing history falls back to medicine counts", () => {
  const saved = { ...medicine, days: [past] };
  assert.deepEqual(calendarProgress([saved, medicine], past, today), { state: "some", label: "1 of 2 medicines complete" });
});
