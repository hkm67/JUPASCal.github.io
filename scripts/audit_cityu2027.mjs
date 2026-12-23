// Run with node scripts/audit_cityu2027.mjs. All input data is local to the 2027 preview.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), "utf8"));
const data = read("Reference(2027)/CityU/CityU_2027_Data.json");
const scale = read("Reference(2027)/CityU/CityU_2027_Scale.json");
const subjects = read("data/raw/subjects.canonical.json");
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/cityu2027.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm",
});
const { scoreCityU2027 } = await import("data:text/javascript;base64," +
  Buffer.from(outputFiles[0].contents).toString("base64"));

const native = process.argv.includes("--native");
let fullApp;
if (native) {
  const json = read("data/processed/JUPAS_2027_Unified_Data.json").filter(p => p.institution === "CityUHK");
  assert.equal(json.length, data.length);
  const appBundle = await build({
    entryPoints: [fileURLToPath(new URL("src/lib/results.ts", root))],
    bundle: true, write: false, platform: "node", format: "esm", define: { __ADMISSION_CYCLE__: '"2027"' },
  });
  const { buildProgrammeResult } = await import("data:text/javascript;base64," +
    Buffer.from(appBundle.outputFiles[0].contents).toString("base64"));
  const byCode = new Map(json.map(p => [p.jupas_code, p]));
  fullApp = (code, grades) => {
    const result = buildProgrammeResult(byCode.get(code), grades);
    return { totalScore: result.calculation.incomplete ? null : result.calculation.totalScore,
      eligible: result.eligibility.eligible };
  };
}

const rows = new Map(data.map(r => [r.jupas_code, r]));
assert.equal(rows.size, 60);
assert.equal(data.length, 60);
const [chi, eng, math, csd] = subjects.core;
const { module_1: m1, module_2: m2, combined: m12 } = subjects.math_extended;
const [french, , japanese, korean, , urdu] = subjects.category_c;
const core = { [chi]: "3", [eng]: "3", [math]: "3", [csd]: "A" };
let checks = 0;
function check(code, grades, totalScore, eligible) {
  const result = scoreCityU2027(rows.get(code), scale, { ...core, ...grades });
  assert.deepEqual([result.totalScore, result.eligible], [totalScore, eligible],
    code + " " + JSON.stringify({ grades, expected: [totalScore, eligible], result }));
  if (totalScore === null) {
    assert.ok(result.notes.length);
    assert.deepEqual(result.selected, []);
  } else {
    assert.equal(new Set(result.selected.map(item => item.subject)).size, 5);
    assert.ok(result.selected.every(item => item.subject !== csd && item.basePoints > 0));
    assert.equal(result.selected.reduce((sum, item) => sum + item.weightedScore, 0), totalScore);
  }
  checks++;
  return result;
}

// Independent weighted maximum. Enumerate every permissible five from an
// eight-subject profile and award JS1211's single maths premium only once.
function maximum(row, grades) {
  const subjects = Object.keys(grades).filter(s => s !== csd);
  const fixed = row.calculation_constraints.find(c => c.type === "compulsory_subjects")?.subjects ?? [];
  const pool = row.calculation_constraints.find(c => c.type === "compulsory_subject_pool");
  let best = 0;
  function choose(index, chosen) {
    if (chosen.length === 5) {
      if (!fixed.every(s => chosen.includes(s))) return;
      if (pool && !chosen.some(s => pool.subjects.includes(s))) return;
      let score = chosen.reduce((sum, s) => sum + scale.category_a[grades[s]] * (row.subject_weights_2027[s] ?? 1), 0);
      if (row.jupas_code === "JS1211") {
        const maths = chosen.filter(s => [math, m1, m2].includes(s));
        score += 0.5 * Math.max(0, ...maths.map(s => scale.category_a[grades[s]]));
      }
      best = Math.max(best, score);
      return;
    }
    for (let i = index; i < subjects.length; i++) choose(i + 1, [...chosen, subjects[i]]);
  }
  choose(0, []);
  return best;
}

const profile = { [chi]: "4", [eng]: "5", [math]: "4", [csd]: "Attained", [m2]: "5*",
  Biology: "3", Chemistry: "4", Economics: "5**", Physics: "5" };
for (const row of data) {
  const code = row.jupas_code;
  const allowed = { ...profile };
  if (!row.elective_policy.allow_m1_m2) delete allowed[m2];
  const best = maximum(row, allowed);
  check(code, profile, best, true);
  check(code, { ...profile, [csd]: "U" }, best, false);
  check(code, {}, null, false);
  const reversed = Object.fromEntries(Object.entries(profile).reverse());
  assert.equal(scoreCityU2027(row, scale, reversed).totalScore, best);
}

// Direct examples from the published tables, including eligibility that
// differs from score selection. JS1202 requires Chemistry in both branches.
check("JS1202", { [math]: "2", Chemistry: "3", Physics: "3" }, 17.5, true);
check("JS1202", { [math]: "2", Chemistry: "3", Economics: "3" }, 17.5, false);
check("JS1202", { Chemistry: "3", Economics: "3" }, 18.75, true);
check("JS1202", { Biology: "3", Economics: "3" }, 17.25, false);
check("JS1202", { Chemistry: "3", Biology: "3", [csd]: "", "Liberal Studies": "2" }, 18.75, true);
check("JS1202", { Chemistry: "3", Biology: "3", [csd]: "", "Liberal Studies": "1" }, 18.75, false);
check("JS1211", { [math]: "4", [m1]: "5", Chemistry: "3" }, 24.25, true);
check("JS1211", { [math]: "5", [m1]: "4", Chemistry: "3" }, 24.25, true);
check("JS1200", { Chemistry: "3", [m1]: "5" }, 21.875, true);
check("JS1200", { Chemistry: "3", [m2]: "5" }, 23.25, true);
check("JS1200", { Chemistry: "3", [m1]: "5", [m2]: "5" }, 23.25, true);
check("JS1200", { [m1]: "5", [m2]: "5" }, null, false);
check("JS1200", { Chemistry: "3", [m12]: "5", "m12:module": m2 }, 23.25, true);
check("JS1200", { Chemistry: "3", [m12]: "5" }, null, null);
check("JS1050", { Geography: "5**", Economics: "5**", Biology: "3" }, 28.5, true);
check("JS1050", { Geography: "5**", Economics: "5**", History: "5" }, null, false);
check("JS1801", { [eng]: "5", Biology: "3", Chemistry: "3", [m1]: "5**", [japanese]: "N1" }, 17.5, true);
check("JS1801", { [eng]: "5", Biology: "3", Physics: "5", Economics: "5" }, null, false);
check("JS1120", { Economics: "3", Physics: "3" }, 18.75, true);
check("JS1063", { [eng]: "5", Physics: "3", Economics: "3" }, 23.25, true);

// Exact language scales, named ApL exception, unresolved ApL cluster and legacy grades.
for (const [language, level, points] of [[japanese, "N1", 7], [korean, "Grade 5", 5.5], [french, "A2", 3], [urdu, "B+", 5.5]]) {
  check("JS1000", { [math]: "4", Economics: "3", [language]: level, "cat-c:subject": language }, 13 + points, true);
}
check("JS1000", { [math]: "4", Economics: "3", [japanese]: "A" }, null, null);
check("JS1200", { Biology: "3", [japanese]: "N1" }, null, false);
const med = "Medical Laboratory Science";
const distinction = "Attained with Distinction (II)";
check("JS1300", { Biology: "3", [med]: distinction }, 19.75, true);
check("JS1300", { Biology: "3", [med]: "Attained with Distinction (I)" }, null, false);
check("JS1300", { Biology: "3", "Fashion Image Design": distinction }, null, false);
check("JS1041", { Biology: "3", "Fashion Image Design": distinction }, null, null);
check("JS1000", { "Combined Science: Biology + Chemistry": "4" }, null, null);
check("JS1000", { "Chinese (IGCSE)": "A" }, null, null);
check("JS1000", { [math]: "4", Physics: "5", "elective-1:subject": "Physics" }, null, false);

for (const [code, override] of [
  ["JS1000", { formula_2027: "Best 4 subjects" }],
  ["JS1000", { scoring_basis_year: 2026 }],
  ["JS1000", { subject_weights_2027: { Biology: 2.5 } }],
  ["JS1000", { calculation_constraints: [] }],
  ["JS1000", { min_requirements_2027: {} }],
  ["JS1202", { min_requirements_2027: { ...rows.get("JS1202").min_requirements_2027, alternatives: [] } }],
  ["JS1211", { best_of_weights_2027: [] }],
  ["JS1050", { calculation_constraints: rows.get("JS1050").calculation_constraints.slice(0, 1) }],
]) {
  const result = scoreCityU2027({ ...rows.get(code), ...override }, scale, profile);
  assert.equal(result.totalScore, null);
  assert.equal(result.eligible, null);
}
// Independently search the allowed five-subject subsets for varied grades,
// including cases where a compulsory subject is well below the other grades.
let state = 202701;
function pick(options) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return options[Math.floor(state / 2 ** 32 * options.length)];
}
const levels = Object.keys(scale.category_a);
const current = subjects.category_a.filter(s => !/^(Combined Science|Integrated Science)/.test(s));
const n = 1000;
let incomplete = 0;
for (let i = 0; i < n; i++) {
  const grades = { [chi]: pick(levels), [eng]: pick(levels), [math]: pick(levels), [csd]: "A" };
  if (i % 3) grades[i % 3 === 1 ? m1 : m2] = pick(levels);
  let pool = current;
  const electives = 2 + (Math.floor(i / 3) % 3);
  for (let j = 0; j < electives; j++) {
    const s = pick(pool);
    grades[s] = pick(levels);
    pool = pool.filter(other => s !== other && !(s.startsWith("Technology and Living") && other.startsWith("Technology and Living")));
  }
  const reverse = Object.fromEntries(Object.entries(grades).reverse());
  for (const row of data) {
    const allowed = { ...grades };
    if (!row.elective_policy.allow_m1_m2) {
      delete allowed[m1];
      delete allowed[m2];
    }
    const expected = maximum(row, allowed) || null;
    const a = scoreCityU2027(row, scale, grades);
    const b = scoreCityU2027(row, scale, reverse);
    if (native) {
      const actual = fullApp(row.jupas_code, grades);
      if (actual.totalScore !== expected || actual.eligible !== a.eligible) {
        throw new Error(JSON.stringify({ index: i, code: row.jupas_code, grades, expected, actual, eligible: a.eligible }));
      }
    }
    if (expected === null) incomplete++;
    if (a.totalScore !== expected || b.totalScore !== expected || a.eligible !== b.eligible || a.eligible === null)
      throw new Error(JSON.stringify({ index: i, code: row.jupas_code, grades, expected, a, b }));
  }
}
console.log(`PASS — CityUHK 2027 preview, ${checks} focused cases and ${n * rows.size} comparisons across ${rows.size} programmes, ${incomplete} incomplete selections`);
if (native) console.log(`Full app matched the independent maximum on all ${n * rows.size} CityUHK cases.`);
