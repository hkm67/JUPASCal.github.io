// Complete the *subject-set* dimension of current Category A entry tests.
// No production matching, grade mapping or alias helpers enter the expectation.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { scoringFingerprint } from "./utils/scoring_inputs.mjs";

const rosterSize = cycle === "2026" ? 422 : 432;
const requirementKey = `min_requirements_${cycle}`;
const root = new URL("../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const fingerprint = () => scoringFingerprint(cycle, ["scripts/audit_subject_sets.mjs"]);
const inputs = fingerprint();
const registry = read("data/raw/subjects.canonical.json");
const rows = read(runtime.programmes);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/calculator.ts", root))],
  bundle: true, platform: "node", format: "esm", write: false, define: { __ADMISSION_CYCLE__: JSON.stringify(cycle) },
});
const { checkEligibility } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const [chi, eng, maths, csd] = registry.core;
const { module_1: m1, module_2: m2, combined } = registry.math_extended;
const academic = registry.category_a.filter(s => !/^(Combined Science:|Integrated Science$)/.test(s));
const technology = s => s.startsWith("Technology and Living (");
const rank = ["U", "1", "2", "3", "4", "5", "5*", "5**"];
assert.equal(academic.length, 20);
assert.equal(academic.filter(technology).length, 2);

function* sets(chosen = [], start = 0) {
  yield chosen;
  if (chosen.length === 4) return;
  for (let i = start; i < academic.length; i++) {
    if (technology(academic[i]) && chosen.some(technology)) continue;
    yield* sets([...chosen, academic[i]], i + 1);
  }
}

// For two elective pools, a distinct assignment exists exactly when each
// pool has enough candidates and their union covers the sum of the demands.
// Count sets directly so that a greedy assignment or a reused subject in
// the production matcher cannot agree with the expectation accidentally.
function poolMask(pool, allowModule, subjects, grades) {
  if (!pool) return 0;
  const names = pool.subjects;
  let mask = 0;
  for (const [i, s] of subjects.entries()) {
    if (rank.indexOf(grades[s]) < rank.indexOf(pool.grade)) continue;
    const extended = s === m1 || s === m2;
    if (extended && (pool.exclude_m1_m2 || !allowModule)) continue;
    if (names.includes(s) || names.includes("Any") || names.includes("*") ||
        names.includes(extended ? combined : "CategoryA")) mask |= 1 << i;
  }
  return mask;
}

const popCount = Array.from({ length: 32 }, (_, i) => i.toString(2).split("1").length - 1);
function satisfies(rule, allowModule, subjects, grades) {
  for (const [key, name] of [["chi", chi], ["eng", eng], ["math", maths]]) {
    if (rule[key] && rank.indexOf(grades[name]) < rank.indexOf(rule[key].replace(/\^$/, ""))) return false;
  }
  const a = poolMask(rule.elect1, allowModule, subjects, grades);
  const b = poolMask(rule.elect2, allowModule, subjects, grades);
  const n = rule.elect1?.count ?? 0, m = rule.elect2?.count ?? 0;
  return popCount[a] >= n && popCount[b] >= m && popCount[a | b] >= n + m;
}

const probes = {
  threshold: () => "3",
  varied: i => ["4", "5", "3", "2", "4", "3", "5*", "5"][i],
  high: () => "5**",
};
const cases = rows.map(row => {
  const requirement = row[requirementKey];
  const rules = [requirement, ...(requirement.alternatives ?? [])];
  for (const rule of rules) {
    assert.ok(!rule.csd || rule.csd === "A");
    for (const g of [rule.chi, rule.eng, rule.math, rule.elect1?.grade, rule.elect2?.grade]) {
      assert.ok(g == null || rank.includes(g.replace(/\^$/, "")), "Unknown minimum " + g);
    }
  }
  return { row, rules, allowModule: (row.entry_allow_m1_m2 ?? row.allow_m1_m2) !== false,
    passes: Object.fromEntries(Object.keys(probes).map(k => [k, 0])) };
});
assert.equal(cases.length, rosterSize);
assert.equal(new Set(rows.map(row => row.jupas_code)).size, rosterSize);
const bySize = [0, 0, 0, 0, 0];
let count = 0;
for (const choice of sets()) {
  bySize[choice.length]++;
  for (const module of [null, m1, m2]) {
    const subjects = module ? [...choice, module] : choice;
    for (const [name, grade] of Object.entries(probes)) {
      const grades = Object.fromEntries([chi, eng, maths, ...subjects].map((s, i) => [s, grade(i)]));
      grades[csd] = "A";
      for (const { row, rules, allowModule, passes } of cases) {
        const expected = rules.some(r => satisfies(r, allowModule, subjects, grades));
        const actual = checkEligibility(grades, row[requirementKey], row).eligible;
        if (expected !== actual) throw new Error(JSON.stringify({ code: row.jupas_code, grades, expected, actual }));
        if (actual) passes[name]++;
      }
      count++;
    }
  }
}
assert.deepEqual(bySize, [1, 20, 189, 1122, 4692]);
assert.equal(inputs, fingerprint(), "The input data or code changed while checking subject sets.");
const programmes = Object.fromEntries(cases.map(({ row, passes }) => [row.jupas_code, passes]));
const report = { cycle, fingerprint: inputs, bySize, moduleChoices: 3,
  gradePatterns: Object.keys(probes), profiles: count, pairs: count * cases.length, programmes };
const dir = new URL(verificationDir + "/", root);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("academic-sets.json", dir), JSON.stringify(report, null, 2) + "\n");
console.log("Matched all " + report.pairs + " academic subject checks across " + count + " profiles.");
console.log("CSD attained, three grade patterns. Score gates, retakes and other categories are tested separately.");
