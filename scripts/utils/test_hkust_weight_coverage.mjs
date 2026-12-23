import assert from "node:assert/strict";
import test from "node:test";
import { hkustCoverage } from "./hkust_weight_coverage.mjs";

const engine = {
  canonicalSubject: s => s, normalizeSubjectKey: s => s,
  CORE_SUBJECTS: ["English", "Math", "Chinese"], CAT_B_SUBJECTS: [], CAT_C_SUBJECTS: ["French"],
};
const core = ["English", "Math"].map(subject => ({ type: "required", subject, weight: 2 }));
const slot = (subjects = [], subject_filter = []) => ({
  type: "best_from_pool", subject_filter, eligible_categories: ["Core", "Category A"],
  weights: subjects.length ? [{ subjects, weight: 1.5 }] : [],
});
function audit(...steps) {
  return hkustCoverage({
    jupas_code: "fixture", admission_year: 2027, hkust_formula_steps: [...core, ...steps],
  }, engine);
}
function pick(subject, multiplier = 1) {
  return { subject, multiplier, weightedScore: 4 * multiplier };
}
const required = [pick("English", 2), pick("Math", 2)];
const science = ["Physics", "Biology"];

test("each observed contribution is assigned only to its own position", () => {
  const auditRun = audit(slot(science), slot(science), slot());
  const weighted = [...required, pick("Physics", 1.5), pick("Biology", 1.5)];
  auditRun.observe([...weighted, { ...pick("Chinese"), isBonus: true }]);
  assert.ok(auditRun.slots.every(s => !s.observed));
  auditRun.observe([...weighted, pick("Chinese")]);
  const third = auditRun.slots[2].weights;
  assert.equal(third.Physics.observed, true);
  assert.equal(third.Biology.observed, false);
  assert.equal(third.Biology.interchangeable, true);
  auditRun.observe([...required, pick("Biology", 1.5), pick("Physics", 1.5), pick("Chinese")]);
  assert.deepEqual(third.Biology, { expected: 1.5, observed: true });
});

test("a one-way subject match cannot establish a two-way exchange", () => {
  const run = audit(slot(["Physics"], ["Physics"]), slot(science), slot());
  run.observe([...required, pick("Physics", 1.5), pick("Biology", 1.5), pick("Chinese")]);
  assert.deepEqual(run.slots[3].weights.Physics, { expected: 1.5, observed: false });
  assert.throws(() => run.observe([...required, pick("Physics"), pick("Biology"), pick("Chinese")]));
  assert.throws(() => run.observe([...required, pick("Physics", 1.5), pick("Biology", 1.5), pick("French")]));
});

test("a single winner never credits both alternatives", () => {
  const run = audit({ type: "better_of", options: [
    [slot(), slot(), slot()], [slot(science, science), slot(), slot()],
  ] });
  run.observe([...required, pick("Physics", 1.5), pick("History"), pick("Chinese")]);
  assert.ok(run.slots.filter(s => s.branch === 1).every(s => !s.observed));
  assert.ok(run.slots.filter(s => s.branch === 2).every(s => s.observed));
  run.observe([...required, pick("Music"), pick("History"), pick("Chinese")]);
  assert.ok(run.slots.every(s => s.observed));
});

test("both 2026 and 2027 use the alternative slot recipes", () => {
  const options = [[slot(), slot(), slot()], [slot(science, science), slot(), slot()]];
  for (const admission_year of [undefined, 2027]) {
    const run = hkustCoverage({ jupas_code: "fixture", admission_year,
      hkust_formula_steps: [...core, { type: "better_of", options }] }, engine);
    assert.equal(run.slots.length, 8);
    run.observe([...required, pick("Music"), pick("History"), pick("Chinese")]);
    assert.ok(run.slots.filter(s => s.branch === 1).every(s => s.observed));
    assert.ok(run.slots.filter(s => s.branch === 2).every(s => !s.observed));
  }
});
