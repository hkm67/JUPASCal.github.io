// Offline replay of actual institutional calculators, plus separate checks of
// 2027 handbook differences. Refresh only with collect_cuhk_hku_polyu_cases.py.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const subjects = read("data/raw/subjects.canonical.json");
const roster = read("Reference(2027)/JUPAS/roster.json");
const data = read("data/processed/JUPAS_2027_Unified_Data.json");
const rows = new Map(data.map(p => [p.jupas_code, p]));
assert.equal(rows.size, data.length);
const [chi, eng, math, csd] = subjects.core;
const { module_1: m1, module_2: m2 } = subjects.math_extended;
const urdu = subjects.category_c.find(s => s.startsWith("Urdu:"));
const french = subjects.category_c.find(s => s.startsWith("French:"));
const japanese = subjects.category_c.find(s => s.startsWith("Japanese:"));
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/calculator.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm",
  define: { __ADMISSION_CYCLE__: JSON.stringify("2027") },
});
const { calculateScore, checkEligibility, applyExtraEligibility } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

function eligible(code, grades, retakes = []) {
  const p = rows.get(code);
  return checkEligibility(grades, p.min_requirements_2027, p, retakes).eligible;
}

function score(code, grades, year = "2027", retakes = []) {
  return calculateScore(grades, rows.get(code), year, retakes).totalScore;
}

// CUHK's 2026 calculator protects the best Biology/Chemistry grade. The
// Faculty FAQ instead averages the lowest of all six with the higher module.
// Identify all four conflicting source cases by exact inputs and check both
// numbers. Do not adjust any other official result, including ordinary ties.
const facultyExamples = new Set();
function facultyOverride(code, grades, captured) {
  if (!["JS4501", "JS4502"].includes(code) || grades.History !== "5") return false;
  const science = grades.Biology === "3" ? "Biology" : "Chemistry";
  const module = science === "Biology" ? m2 : m1;
  assert.deepEqual(grades, { [chi]: "5", [eng]: "5", [math]: "5", [csd]: "A",
    [science]: "3", Economics: "5", History: "5", [module]: "5**" });
  assert.equal(captured, 29);
  const expected = 5 * 5 + (3 + 7) / 2;
  assert.equal(score(code, grades, "2026"), expected);
  assert.equal(score(code, grades), expected);
  facultyExamples.add(code + science);
  return true;
}

for (const [school, year, count, profiles, extras] of [
  ["CUHK", 2026, 72, 32, 10], ["HKU", 2027, 60, 48, 0], ["PolyU", 2027, 47, 48, 48],
]) {
  const f = read("Reference(2027)/" + school + "/calculator_cases.json");
  const codes = Object.keys(roster).filter(c => roster[c].institution === school && c !== "JS4472").sort();
  assert.equal(codes.length, count);
  assert.deepEqual(Object.keys(f.totals).sort(), codes);
  assert.equal(f.basis_year, year);
  assert.equal(f.grades.length, profiles);
  assert.equal(new Set(f.grades.map(g => JSON.stringify(g))).size, profiles);
  assert.equal(new Set(f.seeds).size, 20);
  assert.equal(f.additional.length, extras);
  let matches = 0, rejections = 0, overrides = 0, nursingExceptions = 0;
  function compare(code, grades, captured, label, extra) {
    const p = rows.get(code);
    assert.equal(p.institution, school);
    assert.equal(p.admission_year, 2027);
    // Public tools check base grades. JS4502 has an additional, separate
    // admission threshold tested below.
    // The generic PolyU tool calculates a numeric score for these eight
    // language profiles. Both Nursing listings require two Category A
    // electives. Keep checking every total in addition to that stricter gate.
    const nursing = ["JS3337", "JS3648"].includes(code);
    const academicPasses = Object.entries(grades).filter(([subject, grade]) =>
      (subjects.category_a.includes(subject) || subject === m1 || subject === m2)
      && ["3", "4", "5", "5*", "5**"].includes(grade)).length;
    const nursingException = nursing && captured !== null && academicPasses < 2;
    if (nursingException) {
      assert.ok(subjects.category_c.some(s => grades[s]), label);
      nursingExceptions++;
    }
    assert.equal(eligible(code, grades), captured !== null && !nursingException, label + " minimum grades");
    if (captured === null) {
      rejections++;
    } else if (extra && facultyOverride(code, grades, captured)) {
      overrides++;
    } else {
      const result = score(code, grades, String(year));
      assert.ok(Number.isFinite(captured) && Math.abs(captured - result) < 1e-6,
        label + " official " + captured + ", calculated " + result);
      matches++;
    }
  }
  for (const [code, totals] of Object.entries(f.totals)) {
    assert.equal(totals.length, profiles);
    totals.forEach((value, i) => compare(code, f.grades[i], value, code + " profile " + i, false));
  }
  f.additional.forEach(({ code, grades, score }, i) => {
    assert.ok(codes.includes(code));
    compare(code, grades, score, code + " extra " + i, true);
  });
  if (school === "PolyU") {
    assert.equal(nursingExceptions, 8, "Review PolyU Nursing admissions overrides");
    for (const code of codes) {
      const p = rows.get(code);
      const accepts = Array.isArray(p.entry_apl_policy ?? p.apl_policy);
      const trials = f.additional.filter(item => item.code === code);
      assert.equal(trials.length, accepts ? 3 : 0, code + " ApL observations");
    }
  }
  assert.equal(matches + rejections + overrides, count * profiles + extras);
  console.log(school, year, count, "programmes,", matches, "score matches,", rejections,
    "minimum-grade rejections,", overrides, "faculty rulings,", nursingExceptions, "Nursing eligibility overrides");
}
assert.equal(facultyExamples.size, 4);

// Independent calculations for new or changed programmes. The public CUHK
// calculator still uses the preceding year's weights as of December 2026.
const core = { [chi]: "4", [eng]: "4", [math]: "4", [csd]: "A" };
const science = { ...core, Biology: "4", Chemistry: "4" };
const full = { ...science, Physics: "4", [m1]: "4" };
assert.equal(rows.get("JS4472").scoring_basis_year, 2027);
assert.equal(score("JS4472", full), 3 * 4 * 1.75 + 2 * 4 * 1.25);
assert.ok(eligible("JS4472", full));
assert.ok(!eligible("JS4472", { ...full, [math]: "3" }));
assert.ok(!eligible("JS4472", { ...core, Economics: "4", History: "5" }));
const maths = { ...science, [m1]: "4" };
assert.equal(score("JS4361", maths, "2026"), 30);
assert.equal(score("JS4361", maths), 32);
assert.equal(score("JS4898", science, "2026"), 20);
assert.equal(score("JS4898", science), 21.2);
assert.ok(eligible("JS4238", { ...science, [math]: "3", [m2]: "5" }));
assert.ok(!eligible("JS4238", { ...science, [math]: "3", [m2]: "4" }));
assert.ok(!eligible("JS4501", { ...core, Biology: "4", [m2]: "5**" }));
assert.equal(score("JS4501", { ...science, [m1]: "5**" }), 23.5);
// CUHK's public form gives half the module with five graded subjects,
// even at or below the weakest grade. The app flags the faculty caveat.
for (const code of ["JS4501", "JS4502"]) {
  const five = { [chi]: "5", [eng]: "5", [math]: "5", [csd]: "A", Biology: "4", Economics: "5" };
  for (const [level, total] of [["", 24], ["2", 25], ["3", 25.5], ["4", 26], ["5", 26.5], ["5**", 27.5]]) {
    for (const module of [m1, m2]) {
      const grades = level ? { ...five, [module]: level } : five;
      assert.equal(score(code, grades, "2026"), total);
      assert.equal(score(code, grades), total);
    }
  }
}
function gps(grades) {
  const p = rows.get("JS4502");
  const base = checkEligibility(grades, p.min_requirements_2027, p);
  return applyExtraEligibility(base, p, grades, score("JS4502", grades)).eligible;
}
const forty = { [chi]: "5**", [eng]: "5**", [math]: "5**", [csd]: "A",
  Biology: "5**", Chemistry: "5*", Physics: "5*" };
assert.equal(score("JS4502", forty), 40);
assert.ok(gps(forty));
assert.ok(!gps({ ...forty, Physics: "5" }));
assert.equal(score("JS6298", science, "2026"), 8 + 6 + 6 + 6 + 4);
assert.equal(score("JS6298", science), 20);
assert.ok(eligible("JS6133", science));
assert.ok(!eligible("JS6133", { ...science, [eng]: "3" }));
assert.ok(eligible("JS6626", full));
assert.ok(!eligible("JS6626", full, ["Chemistry"]));
assert.ok(eligible("JS6456", full, ["Chemistry"]));
assert.equal(score("JS6456", { ...science, Physics: "4" }, "2027", ["Chemistry"]), 23.6);
for (const code of ["JS6133", "JS3240"]) {
  assert.ok(eligible(code, { ...core, Biology: "4", [urdu]: "E" }));
}
const language = { ...core, Biology: "4", Chemistry: "4" };
assert.equal(score("JS3240", language, "2026"), 4 * (10 + 10 + 7 + 5 + 5));
assert.equal(score("JS3240", language), 4 * (7 + 10 + 7 + 5 + 5));
const apl = { ...science, "AI and Robotics": "Attained with Distinction (II)" };
assert.equal(score("JS3170", apl, "2026"), 4 * (7 + 4 * 10));
assert.equal(score("JS3170", apl), 4 * 5 * 10);

// Two languages may meet both PolyU electives. HKU and CUHK still require
// a Category A subject, and each considers just one language here.
const twoLanguages = { ...core, [french]: "C2", [japanese]: "N1" };
assert.ok(eligible("JS3005", twoLanguages));
for (const code of ["JS6004", "JS4006"]) {
  assert.ok(!eligible(code, twoLanguages));
  assert.ok(eligible(code, { ...twoLanguages, Chemistry: "4" }));
}
assert.equal(score("JS4006", { ...twoLanguages, Chemistry: "4" }), 4 * 4 + 7);
assert.equal(score("JS6004", { ...twoLanguages, Chemistry: "4" }), 4 * 4 + 8.5);
const combined = { ...twoLanguages, Biology: "4", [m1]: "5**" };
assert.equal(score("JS6004", combined), 4 * 4 + 8.5); // one of module or language
assert.equal(score("JS6925", combined), 3 * 4 + 2 * 8.5); // module and language
assert.equal(score("JS6456", combined), 4 * 4 + 8.5); // module only
const subject = "AI and Robotics", other = "AI in Business";
const distinction = "Attained with Distinction (I)";
const appliedOnly = { ...core, [subject]: distinction, [other]: distinction };
assert.ok(!eligible("JS3005", appliedOnly)); // one ApL place
assert.ok(eligible("JS3005", { ...appliedOnly, [japanese]: "N3" }));
assert.ok(!eligible("JS3005", { ...core, [subject]: "Attained", [japanese]: "N3" }));
for (const code of ["JS4006", "JS6004"]) {
  assert.ok(!eligible(code, { ...appliedOnly, Biology: "4" }));
  assert.equal(score(code, { ...science, [subject]: distinction }), score(code, science));
}
console.log("2027 change and boundary cases passed, including JS4472 and JS4502");
