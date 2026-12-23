// Reachability of the scoring rules encoded in the current data. The probes
// measure actual contributions, not whether the source weighting is correct.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildDefines } from "./utils/build_defines.mjs";
import { runtime, cycle } from "./utils/runtime_data.mjs";

const root = new URL("../", import.meta.url);
const rows = JSON.parse(readFileSync(new URL(runtime.programmes, root), "utf8"));
const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL("src/lib/", root)),
    contents: 'export { buildProgrammeResult } from "./results"; export { categoryCLevelOptions } from "./categoryC"; export * from "./subjects";' },
  bundle: true, write: false, platform: "node", format: "esm", define: buildDefines,
});
const engine = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const { buildProgrammeResult, categoryCLevelOptions, CAT_A_SUBJECTS, CAT_B_SUBJECTS, CAT_C_SUBJECTS,
        CORE_SUBJECTS, M1_SUBJECT, M2_SUBJECT, M12_SUBJECT, canonicalSubject } = engine;
const [chi, eng, math, csd] = CORE_SUBJECTS;
const known = new Set([...CORE_SUBJECTS, ...CAT_A_SUBJECTS, ...CAT_B_SUBJECTS, ...CAT_C_SUBJECTS, M1_SUBJECT, M2_SUBJECT]);
const core = { [chi]: "3", [eng]: "3", [math]: "3", [csd]: "A" };
function strongest(subject) {
  if (CAT_C_SUBJECTS.includes(subject)) return categoryCLevelOptions(subject)[0];
  if (CAT_B_SUBJECTS.includes(subject)) return "Attained with Distinction (II)";
  return "5**";
}
function probes(subject) {
  // Isolate each weight, then add a second elective or fill compulsory slots.
  const base = { ...core, [subject]: strongest(subject) };
  const options = [{ ...base }];
  const science = /^(Combined Science|Integrated Science)/.test(subject);
  for (const other of ["Economics", "History", ...(science ? [] : ["Biology", "Chemistry", "Physics"])]) {
    if (other !== subject) options.push({ ...base, [other]: "3" });
  }
  if (!science) options.push({ Biology: "3", Chemistry: "3", Physics: "3", ...base });
  // A stronger science can claim HKUST's first pool, leaving ICT in a different slot.
  if (subject === "Information and Communication Technology") options.push({ ...base, Physics: "5**" });
  return options;
}
const programmes = {};
let total = 0, reached = 0, pools = 0, observedPools = 0;
for (const p of rows) {
  // Keep this selection aligned with buildProgrammeResult's historical fields.
  const year = buildProgrammeResult(p, {}).hasScoreData ? "2025" : "2026";
  const weights = p["subject_weights_" + year] ?? {};
  const rules = p["best_of_weights_" + year] ?? [];
  const results = {};
  const poolResults = rules.map(rule => ({ rule, observed: false }));
  const subjects = new Set([...Object.keys(weights), ...rules.flatMap(rule => rule.subjects)]);
  for (const key of subjects) {
    const target = canonicalSubject(key);
    const options = target === M12_SUBJECT ? [M1_SUBJECT, M2_SUBJECT] : [target];
    const actual = new Set();
    for (const s of options.filter(subject => known.has(subject))) {
      for (const grades of probes(s)) {
        const { selected } = buildProgrammeResult(p, grades).calculation;
        for (const item of selected) {
          if (item.isBonus || !(item.weightedScore > 0)) continue;
          if (item.subject === s && !item.isBestOfPool) actual.add(item.multiplier);
          if (!item.isBestOfPool) continue;
          const matches = poolResults.filter(({ rule }) => rule.weight === item.multiplier &&
            rule.subjects.some(name => canonicalSubject(name) === item.subject ||
              (name === M12_SUBJECT && [M1_SUBJECT, M2_SUBJECT].includes(item.subject))));
          if (matches.length === 1) matches[0].observed = true;
        }
      }
    }
    if (!Object.hasOwn(weights, key)) continue;
    const observed = actual.has(weights[key]);
    let reason;
    if (!options.some(s => known.has(s))) reason = "outside subject registry";
    else if (!observed && CAT_C_SUBJECTS.includes(target) && p.category_c_policy === "score_excluded") reason = "language score excluded";
    else if (!observed && p.hkust_formula_steps?.length) reason = "check slot-specific weights";
    else if (!observed) reason = "no matching contribution";
    results[key] = { expected: weights[key], observed, selectedMultipliers: [...actual], reason };
    total++;
    if (observed) reached++;
  }
  pools += rules.length;
  observedPools += poolResults.filter(r => r.observed).length;
  programmes[p.jupas_code] = { weights: results, pools: poolResults };
}
if (!total || !pools || !reached || !observedPools) throw new Error("Empty weight coverage audit");
const dir = new URL("build/verification/", root);
mkdirSync(dir, { recursive: true });
const summary = { total, reached, pools, observedPools };
writeFileSync(new URL("weights.json", dir), JSON.stringify({ cycle, summary, programmes }, null, 2) + "\n");
console.log("Observed subject weights and pools", summary);
