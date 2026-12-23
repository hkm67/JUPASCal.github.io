// Target actual contributions in the production calculator, including years
// whose entry rules differ from the basis of the historical comparison.
// This checks scoring reachability. It does not establish eligibility or
// independently validate the admissions publication.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildDefines } from "./utils/build_defines.mjs";
import { hkustCoverage } from "./utils/hkust_weight_coverage.mjs";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { auditFingerprint } from "./utils/scoring_inputs.mjs";

const root = new URL("../", import.meta.url);
const fingerprint = auditFingerprint(cycle, "weights");
const rows = JSON.parse(readFileSync(new URL(runtime.programmes, root), "utf8"));
const version = readFileSync(new URL(runtime.version, root), "utf8").trim();
const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL("src/lib/", root)),
    contents: `export { buildProgrammeResult } from "./results";
      export { calculateScore, normalizeSubjectKey } from "./calculator";
      export { entryPolicy, scoringBasisYear } from "./scoreBasis";
      export { categoryCLevelOptions } from "./categoryC";
      export * from "./subjects";` },
  bundle: true, write: false, platform: "node", format: "esm", define: buildDefines,
});
const engine = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const { buildProgrammeResult, calculateScore, categoryCLevelOptions, CAT_A_SUBJECTS, CAT_B_SUBJECTS, CAT_C_SUBJECTS,
  CORE_SUBJECTS, LS_SUBJECT: ls, M1_SUBJECT: m1, M2_SUBJECT: m2, M12_SUBJECT: m12, canonicalSubject, normalizeSubjectKey,
  scoringBasisYear, entryPolicy } = engine;
const [chi, eng, math, csd] = CORE_SUBJECTS;
const known = new Set([...CORE_SUBJECTS, ...CAT_A_SUBJECTS, ...CAT_B_SUBJECTS, ...CAT_C_SUBJECTS, m1, m2]);
if (cycle === "2027") known.add(ls);
const core = { [chi]: "3", [eng]: "3", [math]: "3", [csd]: "A" };
function strongest(subject) {
  if (subject === csd) return "A";
  if (CAT_C_SUBJECTS.includes(subject)) return categoryCLevelOptions(subject)[0];
  if (CAT_B_SUBJECTS.includes(subject)) return "Attained with Distinction (II)";
  return "5**";
}
function members(subject) {
  const name = canonicalSubject(normalizeSubjectKey(subject));
  return name === m12 ? [m1, m2] : [name];
}
function* probes(subject) {
  // Isolate each weighting, then add potential competitors or compulsory
  // subjects. Old Combined or Integrated Science results are kept separate.
  const base = { ...core, [subject]: strongest(subject) };
  if (subject === ls) delete base[csd];
  yield { ...base };
  const science = /^(Combined Science|Integrated Science)/.test(subject);
  for (const other of ["Economics", "History", ...(science ? [] : ["Biology", "Chemistry", "Physics"])]) {
    if (other !== subject) yield { ...base, [other]: "3" };
  }
  if (!science) yield { Biology: "3", Chemistry: "3", Physics: "3", ...base };
  if (subject === "Information and Communication Technology") yield { ...base, Physics: "5**" };
}

function* hkustProbes(subjects) {
  // A pair can fill the remaining positions after the three scored cores.
  // Use each academic subject as the stronger and weaker elective, and
  // include a third elective to compete with the compulsory science.
  const choices = [...new Set([...subjects, "Economics", "History", "Biology", "Chemistry", "Physics"])]
    .filter(s => !CORE_SUBJECTS.includes(s) && known.has(s));
  for (const [i, a] of choices.entries()) {
    for (const b of choices.slice(i + 1)) {
      if ([m1, m2].includes(a) && [m1, m2].includes(b)) continue;
      yield { ...core, [a]: "5**", [b]: "3" };
      yield { ...core, [a]: "3", [b]: "5**" };
      yield { ...core, [chi]: "1", Biology: "5*", [a]: "5", [b]: "5" };
      yield { ...core, [chi]: "1", [a]: "5", [b]: "5", Music: "5*" };
    }
  }
}

function summaryCounts() {
  return { programmes: 0, probes: 0, total: 0, reached: 0, pools: 0, observedPools: 0,
    poolSubjects: 0, observedPoolSubjects: 0, hkustSteps: 0, observedHkustSteps: 0,
    hkustWeights: 0, observedHkustWeights: 0, interchangeableHkustWeights: 0 };
}

function audit(p, year, counts) {
  counts.programmes++;
  const view = year === cycle ? entryPolicy(p) : p;
  const fixed = p["subject_weights_" + year] ?? {};
  const pools = (p["best_of_weights_" + year] ?? []).map(rule => ({
    rule, observed: false, maxSelected: 0,
    subjects: Object.fromEntries(rule.subjects.map(s => [s, { observed: false }])),
  }));
  const ust = hkustCoverage(view, engine);
  const subjects = new Set([...Object.keys(fixed), ...pools.flatMap(({ rule }) => rule.subjects)]);
  const actual = new Map();

  function observe(grades) {
    const { selected, totalScore } = calculateScore(grades, p, year);
    if (!Number.isFinite(totalScore)) throw new Error(`${p.jupas_code}: non-finite total in ${year}`);
    counts.probes++;
    ust?.observe(selected);
    const hits = new Map();
    for (const item of selected) {
      if (item.isBonus || !(item.weightedScore > 0)) continue;
      if (!item.isBestOfPool) {
        if (!actual.has(item.subject)) actual.set(item.subject, new Set());
        actual.get(item.subject).add(item.multiplier);
        continue;
      }
      const matches = pools.filter(({ rule }) => rule.weight === item.multiplier &&
        rule.subjects.some(name => members(name).includes(item.subject)));
      if (matches.length !== 1) continue;
      const pool = matches[0];
      for (const name of pool.rule.subjects) {
        if (members(name).includes(item.subject)) pool.subjects[name].observed = true;
      }
      hits.set(pool, (hits.get(pool) ?? 0) + 1);
    }
    for (const [pool, n] of hits) {
      if (n > pool.rule.count) throw new Error(`${p.jupas_code}: too many weighted pool subjects in ${year}`);
      pool.maxSelected = Math.max(n, pool.maxSelected);
      pool.observed = pool.maxSelected === pool.rule.count;
    }
  }

  // Policies can differ even when neither year has explicit subject weights.
  if (!subjects.size) observe({ ...core, Biology: "4", Economics: "4" });
  for (const subject of new Set([...subjects].flatMap(members))) {
    if (known.has(subject)) for (const grades of probes(subject)) observe(grades);
  }
  if (ust) for (const grades of hkustProbes(ust.subjects)) observe(grades);

  const weights = {};
  for (const [key, expected] of Object.entries(fixed)) {
    const options = members(key);
    const found = new Set(options.flatMap(s => [...(actual.get(s) ?? [])]));
    const observed = found.has(expected);
    let reason;
    if (!options.some(s => known.has(s))) reason = "outside subject registry";
    else if (!observed && CAT_C_SUBJECTS.includes(options[0]) &&
      ["none", "score_excluded"].includes(view.category_c_policy)) reason = "language score excluded";
    else if (!observed && ust) reason = "check slot-specific weights";
    else if (!observed) reason = "no matching contribution";
    weights[key] = { expected, observed, selectedMultipliers: [...found], reason };
    counts.total++;
    if (observed) counts.reached++;
  }
  for (const pool of pools) {
    counts.pools++;
    if (pool.observed) counts.observedPools++;
    for (const subject of Object.values(pool.subjects)) {
      counts.poolSubjects++;
      if (subject.observed) counts.observedPoolSubjects++;
    }
  }
  for (const slot of ust?.slots ?? []) {
    counts.hkustSteps++;
    if (slot.observed) counts.observedHkustSteps++;
    for (const weight of Object.values(slot.weights)) {
      counts.hkustWeights++;
      if (weight.observed) counts.observedHkustWeights++;
      else if (weight.interchangeable) counts.interchangeableHkustWeights++;
    }
  }
  return { year, weights, pools, hkustSteps: ust?.slots };
}

const summary = summaryCounts();
const entrySummary = summaryCounts();
const programmes = {};
for (const p of rows) {
  if (Object.hasOwn(programmes, p.jupas_code)) throw new Error(`Duplicate programme ${p.jupas_code}`);
  // Keep the legacy selection aligned with buildProgrammeResult. For 2027
  // the comparison can already be recalculated on the current-year basis.
  const basis = cycle === "2027" ? scoringBasisYear(p) : buildProgrammeResult(p, {}).hasScoreData ? "2025" : "2026";
  const comparison = audit(p, basis, summary);
  if (basis !== cycle && p.entry_score_differs) comparison.entry = audit(p, cycle, entrySummary);
  // The entry and comparison recipes may be identical, yet a year-specific
  // override could accidentally suppress or double-count Liberal Studies.
  // Check both paths explicitly without inflating distinct-entry counts.
  if (cycle === "2027" && [basis, cycle].some(year => Object.hasOwn(p["subject_weights_" + year], ls))) {
    comparison.liberalStudies = {};
    const grades = { ...core, [ls]: "5**", Biology: "3", Economics: "3" };
    for (const year of new Set([basis, cycle])) {
      const expected = p["subject_weights_" + year][ls] ?? 1;
      const { selected } = calculateScore(grades, p, year);
      const results = selected.filter(item => [csd, ls].includes(item.subject));
      const observed = results.length === 1 && results[0].subject === ls &&
        results[0].multiplier === expected && results[0].weightedScore > 0;
      comparison.liberalStudies[year] = { expected, observed };
      if (!observed) throw new Error(`${p.jupas_code}: missed Liberal Studies weight in ${year}`);
    }
  }
  programmes[p.jupas_code] = comparison;
}
if (!summary.total || !summary.pools || !summary.reached || !summary.observedPools ||
    !summary.observedHkustSteps || (cycle === "2027" && !entrySummary.probes)) {
  throw new Error("Empty weight coverage audit");
}
const dir = new URL(verificationDir + "/", root);
mkdirSync(dir, { recursive: true });
const report = { cycle, version, fingerprint, summary, entrySummary, programmes };
writeFileSync(new URL("weights.json", dir), JSON.stringify(report, null, 2) + "\n");
console.log("Observed comparison weights", summary);
if (entrySummary.programmes) console.log("Observed distinct entry weights", entrySummary);
