// Independent HKMU Best Five, HSUHK worked examples and focused exceptions.
// Run on the generated 2027 data. No websites or network access required.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), "utf8"));
const data = read("data/processed/JUPAS_2027_Unified_Data.json");
const hkmu = read("Reference(2027)/HKMU/calculator.json");
const registry = read("data/raw/subjects.canonical.json");
const rows = new Map(data.filter(p => ["CityUHK", "HKMU", "SSSDP"].includes(p.institution)).map(p => [p.jupas_code, p]));
assert.equal(rows.size, 147);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/results.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm", define: { __ADMISSION_CYCLE__: '"2027"' },
});
const { buildProgrammeResult } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const [chi, eng, math, csd] = registry.core;
const ls = registry.legacy_core;
const { module_1: m1, module_2: m2 } = registry.math_extended;
const bafs = "Business, Accounting and Financial Studies", ict = "Information and Communication Technology";
const [french, , japanese, , , urdu] = registry.category_c;
const [, german, , korean] = registry.category_c;
const core = (c = "3", e = "3", m = "3") => ({ [chi]: c, [eng]: e, [math]: m, [csd]: "A" });
const d1 = "Attained with Distinction (I)", d2 = "Attained with Distinction (II)";
const entry = r => r.entryCalculation ?? r.calculation;
const run = (code, grades) => buildProgrammeResult(rows.get(code), grades);
let tests = 0;
function example(code, g, expected) {
  for (const profile of [g, Object.fromEntries(Object.entries(g).reverse())]) {
    const r = run(code, profile);
    const actual = { eligible: r.eligibility.eligible, comparison: r.calculation.totalScore,
      entry: entry(r).totalScore, incomplete: Boolean(r.calculation.incomplete), band: r.band };
    for (const [key, v] of Object.entries(expected)) {
      assert.equal(actual[key], v, JSON.stringify({ code, profile, key, actual, expected }));
    }
  }
  tests++;
}

// HSUHK admission-policy pages give these worked examples. Published
// admission averages are unweighted, so only check entry totals against them.
for (const code of ["JSSH01", "JSSH05"]) {
  example(code, { ...core("4", "4"), [bafs]: "4", Economics: "3", Geography: "5" },
    { entry: 190, comparison: 20, eligible: true });
}
example("JSSH02", { ...core("4", "5*"), [bafs]: "5**", Chemistry: "2", [m2]: "4" }, { entry: 112 });
example("JSSH03", { ...core("3", "4", "4"), Economics: "3", [ict]: "4", [m1]: "3" }, { entry: 50 });
for (const code of ["JSSH02", "JSSH04"]) {
  example(code, { ...core(), [m1]: "5**" }, { eligible: false });
  const apl = { ...core(), "Health Care Practice": d2 };
  example(code, apl, { eligible: true, entry: entry(run(code, core())).totalScore });
  assert.ok(!entry(run(code, apl)).selected.some(c => c.subject === "Health Care Practice"));
  example(code, { ...core(), [japanese]: "N3" }, { eligible: true });
}
example("JSST03", { ...core(), "Health Care Practice": d1 }, { eligible: true, comparison: 11 });
example("JSST03", { ...core(), "Health Care Practice": "Attained" }, { eligible: false });
example("JSST08", { ...core(), "Health Care Practice": d2 }, { eligible: false });
example("JSST08", { ...core(), Biology: "2" }, { eligible: true, comparison: 13 });
example("JSSA01", { ...core(), [japanese]: "N1" }, { eligible: false });
example("JSSC02", { ...core(), Economics: "3" }, { eligible: true, comparison: 12, band: "above-lq" });
for (const code of ["JSSV09", "JSSV13", "JSSV14"]) {
  example(code, { ...core(), "Physical Education": "5", Economics: "5**" }, { eligible: true, comparison: 21, entry: 21 });
  example(code, { ...core(), [csd]: "Attained", "Physical Education": "5" }, { eligible: true, comparison: 21 });
}
example("JSSV10", { ...core(), [m1]: "2" }, { eligible: true });
example("JSSV10", { ...core(), History: "5" }, { eligible: false });
example("JSSY02", { ...core("4", "4", "2"), Economics: "4", Geography: "4", [ict]: "4" },
  { eligible: true, comparison: 20, entry: 18 });
example("JSSY03", { ...core("4", "4", "2"), Economics: "4", Geography: "4", [ict]: "4" },
  { eligible: true, entry: 18, band: "no-score" });
for (const code of ["JSSU40", "JSSU50"]) {
  example(code, { ...core(), "Film Production": d1, [french]: "A2" }, { eligible: false });
  example(code, { ...core(), "Film Production": d2, Biology: "2" }, { eligible: true });
}
example("JS9580", { ...core(), "Child Care and Education": d2, "Child Care and Development": d1 }, { comparison: 23, eligible: true });
example("JSSU66", { ...core(), Biology: "5", Physics: "4" }, { comparison: 18, entry: 19.8, eligible: true });
example("JS9210", { ...core(), "Film Production": d2, "Film and Transmedia": d1 }, { eligible: false, comparison: 15 });
example("JS9210", { ...core(), [ls]: "4", Biology: "3", Chemistry: "1" }, { eligible: false, comparison: 16 });
example("JS9210", { ...core(), [ls]: "5**", Biology: "2", Chemistry: "2" }, { eligible: true, comparison: 18 });
example("JS9210", { ...core(), [ls]: "1", Biology: "2" }, { eligible: false, comparison: 13 });
example("JS9210", { ...core(), [csd]: "U", [ls]: "2", Biology: "3", History: "2" }, { eligible: true, comparison: 14 });
example("JS9210", { ...core(), [french]: "C2", [japanese]: "N1" }, { eligible: true, comparison: 23 });
example("JS9210", { ...core(), [french]: "C2", [japanese]: "N1", [german]: "C2", [korean]: "Grade 6" },
  { eligible: true, comparison: 31 });
example("JS1000", { ...core("5", "5", "5"), [french]: "C2", [japanese]: "N1" }, { eligible: true, incomplete: false });
example("JS1200", { ...core("5", "5", "5"), [french]: "C2", [japanese]: "N1" }, { eligible: false, incomplete: true });
example("JS9210", { ...core(), "Film Production": d2, "Film and Video Studies": d1 }, { eligible: true, comparison: 16 });
example("JS9210", { ...core(), "Digital Advertising": d2, "Digital Brand Communication": d1 }, { eligible: false });
example("JS9210", { ...core(), "Film Production": "Attained", [urdu]: "E" }, { eligible: true });
assert.deepEqual(rows.get("JSSU75").scores_2026, { lq: 15, median: 17 });
for (const code of ["JS1040", "JS1041", "JS1042", "JS1043", "JS1044"]) {
  example(code, { ...core(), "Fashion Image Design": d1, Biology: "3" }, { eligible: true, incomplete: false });
  example(code, { ...core(), "Image Design": d2, Biology: "3" }, { eligible: false, incomplete: true });
}
for (const code of ["JS1300", "JS1805", "JS1806", "JS1807"]) {
  example(code, { ...core(), "Medical Laboratory Science": d1, Biology: "4" }, { eligible: false, incomplete: true });
  example(code, { ...core(), "Medical Laboratory Science": d2, Biology: "4" }, { eligible: true, incomplete: false });
}

// Independent 2027 HKMU calculation. Read each original category scale and
// premium from the archived calculator table. Compare to the app's entry
// calculation, including the 1.2 weights absent in the JSSU66 comparison.
const categories = ["Ln French", "Ln German", "Ln Japan", "Ln Korean", "Ln Spanish", "Ln Urdu"];
const subjectTable = new Map([
  ...[chi, eng, math].map(name => [name, "Core"]),
  ...registry.category_c.map((name, i) => [name, categories[i]]),
  ...registry.category_b.map(name => [name, "App Lrn"]),
]);
// HKMU's written programme remarks specify two points for Attained and
// only the better of CSD and LS, even though 'A' is absent from Core.
const makeScore = (grades, programme) => Object.entries({ ...grades,
  [ls]: String(Math.max(grades[csd] === "A" ? 2 : 0, hkmu.conversion.Core[grades[ls]] ?? 0)) })
  .filter(([s]) => s !== csd)
  .map(([s, grade]) => {
    const points = s === ls ? Number(grade)
      : hkmu.conversion[subjectTable.get(s) ?? "Elective"][grade.replace("Grade ", "G")] ?? 0;
    return Math.round(10 * points * (programme.weights[s] ?? 1));
  }).sort((a, b) => b - a).slice(0, 5).reduce((sum, n) => sum + n, 0) / 10;
const levels = ["1", "2", "3", "4", "5", "5*", "5**"];
const samples = [];
for (let i = 2; i <= 4; i++) {
  const languages = registry.category_c.slice(0, i);
  const grades = Object.fromEntries(languages.map((s, j) => [s, ["C2", "C1", "N1", "Grade 6"][j]]));
  samples.push({ ...core(), ...grades }, { ...core(), ...grades, [ls]: "5**" });
}
for (const [i, language] of registry.category_c.entries()) {
  for (const level of Object.keys(hkmu.conversion[categories[i]])) {
    samples.push({ ...core(), [language]: level.replace(/^G/, "Grade "), Biology: "2", "Child Care and Education": d2 });
  }
}
let state = 202712;
const pick = pool => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return pool[Math.floor(state / 2 ** 32 * pool.length)];
};
for (let i = 0; i < 1000; i++) {
  const g = core(pick(levels), pick(levels), pick(levels));
  if (i % 3 === 0) g[ls] = pick(levels);
  if (i % 9 === 0) delete g[csd];
  if (i % 9 === 3) g[csd] = "U";
  const pool = ["Biology", "Chemistry", "Physics", "Health Management and Social Care", "Chinese Literature",
    "Economics", ict, "Child Care and Education", "Child Care and Development", "Medical Laboratory Science", "Film Production"];
  let remaining = 2 + i % 3, apl = 0;
  if (i % 2) g[pick([m1, m2])] = pick(levels);
  if (i % 5 === 0) {
    const which = pick([0, 1, 2, 3, 4, 5]);
    g[registry.category_c[which]] = pick(Object.keys(hkmu.conversion[categories[which]])).replace(/^G/, "Grade ");
    remaining--;
  }
  while (remaining > 0) {
    const subject = pick(pool);
    pool.splice(pool.indexOf(subject), 1);
    const isApL = subjectTable.get(subject) === "App Lrn";
    if (isApL && apl++ >= 2) continue;
    g[subject] = pick(isApL ? [d1, d2, "Attained"] : levels);
    remaining--;
  }
  samples.push(g);
}
for (const [code, programme] of Object.entries(hkmu.programmes)) {
  for (const [i, grades] of samples.entries()) {
    const actual = entry(run(code, grades)).totalScore;
    assert.equal(actual, makeScore(grades, programme), JSON.stringify({ code, i, grades }));
  }
}
console.log(`Passed ${tests} provider cases in both orders and ${samples.length * Object.keys(hkmu.programmes).length} independent HKMU totals.`);
