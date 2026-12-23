import assert from "node:assert/strict";
import test from "node:test";
import { aggregate } from "./verify_profiles.mjs";

const report = { seed: 3, count: 2, groups: { random: 2 }, profileIds: { random: ["a", "b"] }, differences: 0,
  programmes: { JS1000: { eligible: 1, ineligible: 1, bonus: 1 }, JS1050: { eligible: 0, ineligible: 2, bonus: 0 } } };
const codes = Object.keys(report.programmes);
test("combines both outcomes per programme, counts pairs once and retains gaps", () => {
  const summary = aggregate([report, { ...report, seed: 8, differences: 1 }], codes, [3, 8], 2);
  assert.equal(summary.programmes.JS1000.bonus, 2);
  assert.deepEqual(summary.gaps, ["JS1050"]);
  assert.equal(summary.differences, 1);
  assert.equal(summary.pairs, 8);
  assert.equal(summary.distinctProfiles, 2);
});
test("reject incomplete coverage, stale or duplicate reports", () => {
  for (const bad of [{ seed: 1 }, { groups: {} }, { programmes: {} }, { count: 1 },
    { programmes: { ...report.programmes, JS1000: { eligible: 1, ineligible: 0 } } }])
    assert.throws(() => aggregate([{ ...report, ...bad }], codes, [3], 2));
  assert.throws(() => aggregate([report, report], codes, [3, 3], 2));
});
