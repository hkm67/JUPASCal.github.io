// Offline test of the 2027 calculator, including the distinction between
// recognition of an old result and its contribution to the admission score.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const data = read("data/processed/JUPAS_2027_Unified_Data.json");
const rows = new Map(data.map(p => [p.jupas_code, p]));
assert.deepEqual([...rows.keys()].sort(), Object.keys(read("Reference(2027)/JUPAS/roster.json")).sort());
const { core: [chi, eng, math, csd], legacy_core: ls, math_extended: { module_1: m1 } } =
  read("data/raw/subjects.canonical.json");
assert.equal(ls, "Liberal Studies");
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/calculator.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm",
  define: { __ADMISSION_CYCLE__: JSON.stringify("2027") },
});
const { calculateScore, checkEligibility, applyExtraEligibility } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);
const result = (code, grades) => calculateScore(grades, rows.get(code), "2027");
const score = (code, grades) => result(code, grades).totalScore;
function requirements(code, grades) {
  const p = rows.get(code);
  return checkEligibility(grades, p.min_requirements_2027, p);
}
const eligible = (code, grades) => requirements(code, grades).eligible;

// Use a strong baseline for each school. This isolates CSD/LS from elective
// restrictions, language thresholds, and JS4502's separate total-score gate.
const common = { [chi]: "5", [eng]: "5", [math]: "5", Chemistry: "5", Physics: "5", [m1]: "5" };
const strong = { ...common, Biology: "5" };
const specialised = {
  JS8007: { ...common, Economics: "5" },
  JS8012: { ...common, Geography: "5" },
  // With two electives JS8507 would still pass through an alternative route.
  JS8507: { [chi]: "5", [eng]: "5", [math]: "5", Biology: "5" },
};
const hku = read("Reference(2027)/HKU/ls_calculator_cases.json");
assert.deepEqual({ ...strong, [csd]: "A" }, hku.grades);
assert.equal(Object.keys(hku.results).length, 60);
let usable = 0, currentOnly = 0;
for (const [code, p] of rows) {
  const policy = p.liberal_studies;
  const required = specialised[code] ?? strong;
  assert.ok(p.evidence.includes(policy.source), code);
  assert.ok(eligible(code, { ...required, [csd]: "A" }), code);
  assert.ok(!eligible(code, required), code + " missing result");
  assert.ok(!eligible(code, { ...required, [ls]: "1" }), code + " LS 1");
  assert.equal(eligible(code, { ...required, [ls]: "2" }), policy.accepts_for_csd, code + " LS 2");
  assert.equal(eligible(code, { ...required, [ls]: "5**", [csd]: "U" }),
    policy.accepts_for_csd && !policy.only_if_csd_not_taken, code + " failed CSD");
  const both = { ...required, [csd]: "A", [ls]: "5**" };
  const normal = result(code, both);
  const reversed = result(code, Object.fromEntries(Object.entries(both).reverse()));
  assert.equal(normal.totalScore, reversed.totalScore, code + " order");
  assert.ok(normal.selected.filter(s => s.subject === ls || s.subject === csd).length <= 1, code + " double count");
  if (!policy.counts_for_score && !policy.score_as_csd) {
    for (const year of [2026, 2027]) {
      assert.ok(!(ls in p[`subject_weights_${year}`]), code + " unreachable LS weight");
      assert.ok(p[`best_of_weights_${year}`].every(pool => !pool.subjects.includes(ls)), code + " unreachable LS pool");
    }
    assert.equal(score(code, { ...strong, [ls]: "5**" }), score(code, strong), code + " entry only");
  }
  if (p.institution !== "HKU") continue;
  // The public score calculator accepts the subject without asking the
  // exam year. A restricted programme can therefore display a numeric total
  // there even when its sitting window excludes all Liberal Studies results.
  const source = hku.results[code];
  assert.equal(score(code, { ...strong, [csd]: "A" }), source.CSD, code);
  assert.ok(source["5**"] > source.CSD && source["2"] === source.CSD, code);
  for (const level of ["2", "5**"]) {
    assert.equal(score(code, { ...strong, [ls]: level }), policy.counts_for_score ? source[level] : source.CSD, code);
  }
  if (policy.counts_for_score) {
    usable++;
    // A 5** in LS replaces a 5. JS6602 weights LS at 1.5 and the displaced
    // science at 2. All other usable programmes replace an unweighted 5.
    const weight = code === "JS6602" ? 1.5 : 1;
    assert.equal(source["5**"] - source.CSD, 8.5 * weight - 5.5 * (code === "JS6602" ? 2 : 1), code);
    for (const year of ["2026", "2027"]) {
      const high = calculateScore({ ...strong, [ls]: "5**" }, p, year);
      assert.equal(high.selected.find(s => s.subject === ls)?.multiplier, weight, code + " " + year);
    }
  } else currentOnly++;
}
assert.deepEqual([usable, currentOnly], [17, 43]);

// Literal cases independent of the extracted policy fields.
for (const code of ["JS3240", "JS7225"]) {
  assert.ok(eligible(code, { ...strong, [ls]: "2" }));
  assert.ok(!eligible(code, { ...strong, [ls]: "5**", [csd]: "U" }));
}
for (const code of ["JS6133", "JS6626", "JS6456"]) {
  assert.ok(!eligible(code, { ...strong, [ls]: "5**" }));
}
assert.ok(eligible("JS6004", { ...strong, [ls]: "2" }));
const diploma = { [chi]: "2", [eng]: "2", Biology: "2", History: "2" };
assert.ok(eligible("JS8507", { ...diploma, [ls]: "2" }));
assert.equal(score("JS8507", { ...diploma, [ls]: "2" }), 12);
assert.equal(score("JS8507", { ...diploma, [ls]: "5**", [csd]: "A" }), 17);
assert.ok(!eligible("JS8507", { ...diploma, [ls]: "1" }));
assert.ok(!eligible("JS8507", { [chi]: "2", [eng]: "2", Biology: "2", [ls]: "5**", [csd]: "A" }));
assert.ok(eligible("JS8507", { ...diploma, Physics: "2" })); // Three electives, no Maths or CSD.

const basic = { [chi]: "3", [eng]: "3", [math]: "2", History: "2" };
assert.equal(score("JSST02", { ...basic, [ls]: "5**" }), 12);
assert.equal(score("JSST02", { ...basic, [csd]: "A", [ls]: "5**" }), 12);
assert.equal(score("JS9009", { ...basic, Biology: "2", [ls]: "5**", [csd]: "A" }), 17);
assert.ok(!eligible("JS9009", { ...basic, [ls]: "5**", [csd]: "A" }));
assert.equal(score("JSSV01", { ...basic, [ls]: "5**", [csd]: "A" }), 17);
assert.equal(score("JSSV01", { ...basic, [ls]: "1", [csd]: "A" }), 12);
assert.equal(score("JSSV01", { ...basic, [ls]: "5**", Biology: "5**" }), 22);

// A legacy grade may satisfy CSD at CUHK but cannot raise the 40-point
// total or qualify as one of the four 5** grades in the MBChB-GPS offer rule.
const gps = { [chi]: "5**", [eng]: "5**", [math]: "5**", Biology: "5**", Chemistry: "5*", Physics: "5*", [ls]: "2" };
function final(grades, total) {
  return applyExtraEligibility(requirements("JS4502", grades), rows.get("JS4502"), grades, total).eligible;
}
assert.equal(score("JS4502", gps), 40);
assert.ok(final(gps, 40));
const threeTop = { ...gps, Biology: "5*", [ls]: "5**" };
assert.equal(score("JS4502", threeTop), 39);
assert.ok(!final(threeTop, 40)); // Isolate the grade count by providing a passing total.
assert.ok(!final({ ...gps, [ls]: "1" }, 40));
console.log("Liberal Studies checks passed for", rows.size, "programmes, including",
  usable, "HKU programmes with usable previous sittings and", currentOnly, "with restricted years");
