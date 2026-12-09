import assert from "node:assert/strict";
import test from "node:test";
import {
  kpiDefaults,
  kpiTargets,
  sastWeekStart,
  workdaysElapsed,
} from "../src/platform/calling/desk";

const sast = (value: string) => new Date(`${value}+02:00`);

test("desk weeks start on Monday at midnight South African time", () => {
  // Wednesday 9 December 2026, 14:30 SAST.
  assert.equal(sastWeekStart(sast("2026-12-09T14:30:00")).toISOString(), sast("2026-12-07T00:00:00").toISOString());
  // Sunday night still belongs to the week that started on Monday.
  assert.equal(sastWeekStart(sast("2026-12-13T23:59:00")).toISOString(), sast("2026-12-07T00:00:00").toISOString());
  // Monday 00:30 SAST is 22:30 UTC on Sunday, yet starts a new desk week.
  assert.equal(sastWeekStart(sast("2026-12-14T00:30:00")).toISOString(), sast("2026-12-14T00:00:00").toISOString());
});

test("weekly targets are paced by working hours, Monday to Friday 08:00 to 17:00", () => {
  assert.equal(workdaysElapsed(sast("2026-12-07T07:00:00")), 0);
  assert.equal(workdaysElapsed(sast("2026-12-07T12:30:00")), 0.5);
  assert.equal(workdaysElapsed(sast("2026-12-09T17:00:00")), 3);
  assert.equal(workdaysElapsed(sast("2026-12-12T10:00:00")), 5);
});

test("KPI targets fall back to the desk defaults and the daily call target", () => {
  assert.deepEqual(kpiTargets({}), kpiDefaults);
  assert.equal(kpiTargets({}, 80).dialsPerDay, 80);
  const saved = kpiTargets({ dialsPerDay: 120, showRatePercent: 75 }, 80);
  assert.equal(saved.dialsPerDay, 120);
  assert.equal(saved.showRatePercent, 75);
  assert.equal(saved.bookedPerWeek, kpiDefaults.bookedPerWeek);
  // Unreadable stored targets never break the desk.
  assert.deepEqual(kpiTargets({ showRatePercent: 400 }), kpiDefaults);
  assert.deepEqual(kpiTargets("nonsense"), kpiDefaults);
});
