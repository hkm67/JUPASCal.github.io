import assert from "node:assert/strict";
import test from "node:test";
import { checkCohort, checkSamples, missingSweeps } from "./verification/checks.mjs";

const sample = {
  suite: "quick", profiles: 4, pairs: 4, seeds: [11, 12], pass: true,
  groups: { high: 2, ties: 2 }, distinctByGroup: { high: 2, ties: 1 }, distinctProfiles: 2,
  differences: 0, failed: [], gaps: [],
  programmes: { JS6884: { eligible: 1, ineligible: 3, differences: 0 } },
};
const check = report => checkSamples(report, "quick", ["JS6884"]);

test("allow repeated samples across groups and reject impossible counts", () => {
  check(sample);
  for (const bad of [{ seeds: [11, 11] }, { seeds: [] }, { groups: { high: 1, ties: 2 } },
    { distinctByGroup: { ties: 3, high: 1 } }, { distinctProfiles: 1 }, { distinctProfiles: 4 },
    { pairs: 8 }, { suite: "release" }]) {
    assert.throws(() => check({ ...sample, ...bad }), /sample counts/);
  }
});

test("keep genuine failures reportable and reject a false pass", () => {
  const failing = { ...sample, pass: false, differences: 1, gaps: ["JS6884"], failed: [11],
    programmes: { JS6884: { eligible: 4, ineligible: 0, differences: 1 } } };
  check(failing);
  for (const bad of [{ pass: true }, { gaps: [] }, { differences: 0 }, { programmes: {} }]) {
    assert.throws(() => check({ ...failing, ...bad }), /programme outcomes/);
  }
});

test("check the actual 2026 comparison codes, explanations and row totals", () => {
  const report = { summary: { profiles: 601, programmes: 2, checked: 10, twc: 1, rounded: 2 },
    programmes: { JS6884: { checked: 3, twc: 0, rounded: 2 }, JSST03: { checked: 7, twc: 1, rounded: 0 } } };
  const codes = ["JS6884", "JSST03"];
  checkCohort(report, codes);
  assert.throws(() => checkCohort(report, ["JS6884", "JSST04"]), /2026 scores/);
  for (const change of [
    r => r.summary.checked++,
    r => { r.summary.twc = r.programmes.JSST03.twc = 7.5; },
    r => { r.summary.twc = r.programmes.JSST03.twc = 0.5; },
    r => { r.programmes.JSST03.twc = 0; r.programmes.JS6884.twc = 1; },
    r => { r.programmes.JSST03.rounded = 2; r.programmes.JS6884.rounded = 0; },
  ]) {
    const altered = structuredClone(report);
    change(altered);
    assert.throws(() => checkCohort(altered, codes), /2026 scores/);
  }
});

test("list missing checks for the requested cycle with one shared cohort command", () => {
  const all = { admissions: {}, sets: {}, classes: {}, cohort: {} };
  assert.deepEqual(missingSweeps(all, "2026"), []);
  assert.deepEqual(missingSweeps({ ...all, classes: null, cohort: null }, "2027"),
    ["npm run audit:thresholds:2027", "npm run audit:cohort:2026"]);
});
