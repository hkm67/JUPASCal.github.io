// Audit both formula years against the archived HKUST calculator. Use
// --legacy for 2026 admissions, --extended for additional seeded profiles.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { values: { extended, legacy }, positionals } = parseArgs({
  options: { extended: { type: "boolean" }, legacy: { type: "boolean" } }, allowPositionals: true,
});
assert.ok(positionals.length <= 1, "Pass at most one JSON path");
const cycle = legacy ? "2026" : "2027";
const years = legacy ? ["2025", "2026"] : ["2026", "2027"];
const input = positionals[0] ?? resolve(root, `data/processed/JUPAS_${cycle}_Unified_Data.json`);
const rows = JSON.parse(readFileSync(input, "utf8")).filter(p => p.institution === "HKUST");
const oracle = JSON.parse(execFileSync(
  resolve(homedir(), "miniconda3/envs/jupascal/bin/python"),
  [resolve(root, "scripts/extraction/hkust_oracle.py"),
    ...(extended ? ["--extended"] : []), ...(legacy ? ["--legacy"] : [])],
  { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
));
const { outputFiles } = await build({
  entryPoints: [resolve(root, "src/lib/calculator.ts")],
  bundle: true, write: false, platform: "node", format: "esm",
  define: { __ADMISSION_CYCLE__: JSON.stringify(cycle) },
});
const { calculateScore, checkEligibility } = await import("data:text/javascript;base64," +
  Buffer.from(outputFiles[0].contents).toString("base64"));
assert.equal(rows.length, legacy ? 33 : 34);
assert.deepEqual(rows.map(row => row.jupas_code).sort(), Object.keys(oracle.expected).sort());
assert.equal(oracle.profiles.length, extended ? 381 : 61);
const differences = [];
// Both archives round each contribution to cents before comparing totals.
// Even a half-cent shortfall can put a student below a published median.
const tolerance = 1e-8;
const matches = (actual, expected) =>
  Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(expected - actual) <= tolerance;

function legacyCalculatorRecipe(p) {
  // Reference(2026)/HKUST/ADMISSIONS-REQUIREMENTS-2026.pdf specifies ×2
  // for the sciences in JS5901. The 75.86 ceiling in ADMISSIONS-SCORES-2025.pdf
  // also requires ×2. Its archived calculator instead awards ×1. Validate
  // that version separately, changing only this multiplier on a copy.
  const copy = structuredClone(p);
  const pool = copy.hkust_formula_steps.find(step => step.type === "best_from_pool");
  const science = pool.weights.find(group => group.subjects.includes("Biology"));
  assert.deepEqual(science.subjects.toSorted(), ["Biology", "Chemistry", "Physics"]);
  assert.equal(science.weight, 2);
  assert.equal(p.max_achievable_score, 75.86);
  science.weight = 1;
  return copy;
}

let count = 0, qualified = 0, publishedDifferences = 0, qualifiedPublished = 0;
for (const p of rows) {
  const code = p.jupas_code;
  const archived = legacy && code === "JS5901" ? legacyCalculatorRecipe(p) : p;
  for (const [i, grades] of oracle.profiles.entries()) {
    const expected = oracle.expected[code][i];
    const { eligible } = checkEligibility(grades, p[`min_requirements_${cycle}`], p);
    for (const year of years) {
      const actual = calculateScore(grades, p, year).totalScore;
      const sourceScore = archived === p ? actual : calculateScore(grades, archived, year).totalScore;
      if (archived !== p && i === 0) {
        // All Level 4, Biology and Physics. The PDF adds 4 points.
        assert.equal(actual, 32);
        assert.equal(expected, 28);
      }
      if (!matches(sourceScore, expected) || !Number.isFinite(actual) || actual < sourceScore) {
        differences.push({ code, year, index: i, expected, actual, sourceScore, eligible });
      } else if (!matches(actual, expected)) {
        publishedDifferences++;
        qualifiedPublished += Number(eligible);
      }
      count++;
      qualified += Number(eligible);
    }
  }
}
if (differences.length) {
  console.error(differences.slice(0, 12));
  throw new Error(`${differences.length}/${count} HKUST totals differ from the official calculator, ` +
    `${differences.filter(d => d.eligible).length} for eligible profiles`);
}
console.log(`HKUST ${cycle} checked ${count} comparisons (${qualified} eligible) across both formula years, ` +
  `${rows.length} programmes and ${oracle.profiles.length} profiles.`);
if (legacy) {
  console.log(`JS5901 followed the published ×2 science weight in ${publishedDifferences} differing comparisons ` +
    `(${qualifiedPublished} eligible). All matched the archive when rechecked with its ×1 weight.`);
}
