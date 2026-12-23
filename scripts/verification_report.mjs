// Join reports only when they cover the same data version and programme set.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { auditFingerprint, cohort2026Fingerprint, scoringFingerprint } from "./utils/scoring_inputs.mjs";
import { jupasFingerprint } from "./audit_jupas_requirements.mjs";
import { checkCohort, checkSamples, missingSweeps } from "./verification/checks.mjs";
import { renderCoverage } from "./verification/render.mjs";

const root = new URL("../", import.meta.url);
const dir = new URL(verificationDir + "/", root);
const read = path => JSON.parse(readFileSync(new URL(path, dir), "utf8"));
const args = process.argv.slice(2);
const requireAll = args.at(-1) === "--require-all";
if (requireAll) args.pop();
const [suite = "standard"] = args;
if (args.length > 1 || !["quick", "standard", "release"].includes(suite)) {
  throw new Error("Expected quick, standard or release, optionally followed by --require-all");
}
const profiles = read(suite + "/summary.json");
const weights = read("weights.json");
const boundaries = read("boundaries.json");
const data = JSON.parse(readFileSync(new URL(runtime.programmes, root), "utf8"));
const version = readFileSync(new URL(runtime.version, root), "utf8").trim();
for (const [name, report] of Object.entries({ profiles, weights, boundaries })) {
  if (report.fingerprint !== auditFingerprint(cycle, name) ||
      report.cycle !== cycle || report.version !== version || Object.keys(report.programmes).length !== data.length ||
      !data.every(row => report.programmes[row.jupas_code])) {
    const task = name === "profiles" ? "verify:" + suite : "audit:" + name;
    throw new Error(`Outdated or incomplete ${name} results. Rerun JUPAS_CYCLE=${cycle} npm run ${task}`);
  }
}
const codes = data.map(row => row.jupas_code);
checkSamples(profiles, suite, codes);
const f = n => n.toLocaleString("en-US");
const b = boundaries.summary;
const subjectChecks = [];
const academic = {};
{
  subjectChecks.push("## Academic subject combinations", "");
  const file = "academic-sets.json";
  const sets = existsSync(new URL(file, dir)) ? read(file) : null;
  const expected = scoringFingerprint(cycle, ["scripts/audit_subject_sets.mjs"]);
  if (!sets || sets.fingerprint !== expected) {
    subjectChecks.push("No current subject-set report was included. Run `npm run audit:subjects:" + cycle + "` to add it.", "");
  } else {
    const cases = sets.bySize.reduce((a, b) => a + b, 0);
    if (sets.cycle !== cycle || !cases || sets.profiles !== cases * sets.moduleChoices * sets.gradePatterns.length ||
        sets.pairs !== sets.profiles * data.length || Object.keys(sets.programmes).length !== data.length ||
        !data.every(p => sets.gradePatterns.every(k => Number.isInteger(sets.programmes[p.jupas_code]?.[k])))) {
      throw new Error("Incomplete academic subject coverage. Rerun npm run audit:subjects:" + cycle + ".");
    }
    academic.sets = sets;
    subjectChecks.push(`An independent assignment check matched ${f(sets.pairs)} subject eligibility results across ${f(sets.profiles)} profiles. It used all ${f(cases)} permitted sets of zero to four current Category A electives, with no module, M1 or M2 and three grade patterns (${sets.gradePatterns.join(", ")}). CSD was attained.`, "");
  }
  const classesFile = "threshold-classes.json";
  const classes = existsSync(new URL(classesFile, dir)) ? read(classesFile) : null;
  const thresholdFingerprint = scoringFingerprint(cycle, ["scripts/audit_threshold_classes.mjs"]);
  if (!classes || classes.fingerprint !== thresholdFingerprint) {
    subjectChecks.push("No current threshold-class report was included. Run `npm run audit:thresholds:" + cycle + "` to add it.", "");
  } else {
    const { summary: s, programmes: results } = classes;
    const fields = ["routes", "coreClasses", "electiveClasses", "programmeSets", "gradeChecks",
      "coreChecks", "eligibilityChecks", "eligible", "ineligible"];
    const complete = data.every(({ jupas_code: code }) => {
      const r = results[code];
      return r && fields.every(k => Number.isSafeInteger(r[k]) && r[k] > 0)
        && r.programmeSets === s.setsWithModules && r.coreChecks === r.routes * 9 ** 3 * 3
        && r.eligibilityChecks === r.electiveClasses * r.coreClasses
        && r.eligible + r.ineligible === r.eligibilityChecks;
    });
    if (classes.cycle !== cycle || classes.version !== version || s.failures !== 0 || classes.failures.length ||
        s.programmes !== data.length || Object.keys(results).length !== data.length || s.routes !== b.patterns ||
        s.subjectSets !== 6024 || s.setsWithModules !== s.subjectSets * 3 || !complete ||
        !fields.every(k => Object.values(results).reduce((sum, r) => sum + r[k], 0) === s[k])) {
      throw new Error("Incomplete threshold-class report. Rerun npm run audit:thresholds:" + cycle + ".");
    }
    academic.classes = classes;
    subjectChecks.push(`The threshold check tested ${f(s.gradeChecks)} individual elective grades against pools and ${f(s.coreChecks)} core results against isolated routes. It grouped grades by which pools they qualify for and core results by which routes they activate. An independent assignment algorithm agreed on all ${f(s.eligibilityChecks)} combinations of those classes (${f(s.eligible)} eligible, ${f(s.ineligible)} ineligible).`, "");
  }
  subjectChecks.push("Both checks cover the encoded academic requirements. They exclude score thresholds, retakes, legacy subjects, Applied Learning and Other Languages. The random and source checks cover those separately. Counts from the different checks can overlap.", "");
}
{
  subjectChecks.push("## Independent JUPAS entrance requirements", "");
  const admissionsFile = "jupas-requirements.json";
  const admissions = existsSync(new URL(admissionsFile, dir)) ? read(admissionsFile) : null;
  const sourceFingerprint = jupasFingerprint();
  if (!admissions || admissions.fingerprint !== sourceFingerprint) {
    subjectChecks.push("Run `npm run audit:jupas:" + cycle + "` to add current comparisons against the archived entrance tables.", "");
  } else {
    const { pairs, controls, coreChecks, programmes: decisions } = admissions;
    const complete = data.every(({ jupas_code: code }) => {
      const r = decisions[code];
      const variants = { JS1202: 2, JS4238: 5, JS8507: 3 }[code] ?? 1;
      return r && Number.isInteger(r.eligible) && r.eligible > 0 && Number.isInteger(r.ineligible) &&
        r.ineligible > 0 && r.eligible + r.ineligible === admissions.profiles &&
        r.core?.variants?.length === variants && Number.isInteger(r.core.eligible) && r.core.eligible > 0 &&
        Number.isInteger(r.core.ineligible) && r.core.ineligible > 0 &&
        r.core.eligible + r.core.ineligible === variants * 9 ** 3 * 3;
    });
    if (admissions.cycle !== cycle || admissions.version !== version || admissions.mismatches !== 0 ||
        admissions.profiles !== 15010 || Object.keys(decisions).length !== data.length || !complete ||
        coreChecks !== (data.length + 7) * 9 ** 3 * 3 ||
        pairs !== (229 * 64 + 22 * 8) * data.length || controls !== (22 * 8 + 2) * data.length) {
      throw new Error("Incomplete JUPAS requirements report. Rerun npm run audit:jupas:" + cycle + ".");
    }
    academic.admissions = admissions;
    subjectChecks.push(`The app matched all ${f(pairs + controls + coreChecks)} eligibility decisions from the archived JUPAS tables and documented institution exceptions. A separate parser reads the order, choice groups, alternatives and footnotes.`, "",
      `The ${f(pairs + controls)} elective checks use ${f(admissions.profiles)} profiles per programme. They cover all 229 compatible academic and module pairs at every grade pairing, each subject alongside Japanese N1, and single or empty controls. The three graded cores stay at 5 and CSD at Attained.`, "",
      `The ${f(coreChecks)} core checks use one qualifying set of electives per programme, with extra sets for JS1202, JS4238 and JS8507. They try all 2,187 combinations of missing or graded Chinese, English and compulsory Maths, with CSD missing, unclassified or attained. The two sweeps can overlap and both exclude scores and additional admission gates.`, "");
  }
}
{
  const file = new URL("build/verification/cohort-2026.json", root);
  const cohort = existsSync(file) && JSON.parse(readFileSync(file, "utf8"));
  subjectChecks.push("## 2026 formula in both builds", "");
  if (cohort && cohort.fingerprint === cohort2026Fingerprint()) {
    const { checked, profiles, programmes, rounded, twc } = cohort.summary;
    // Only continuing codes actually scored on the 2026 basis qualify.
    const rowsFor = year => year === cycle ? data :
      JSON.parse(readFileSync(new URL(`data/processed/JUPAS_${year}_Unified_Data.json`, root), "utf8"));
    const older = new Set(rowsFor("2026").map(p => p.jupas_code));
    const shared = rowsFor("2027").filter(p => p.scoring_basis_year === 2026 && older.has(p.jupas_code));
    checkCohort(cohort, shared.map(row => row.jupas_code));
    academic.cohort = cohort;
    subjectChecks.push(`The 2026 entry formula and the 2027 historical comparison shared ${programmes} programme codes on the 2026 basis. Of ${f(checked)} checks meeting the 2026 subject requirements, ${f(checked - rounded - twc)} matched exactly. HKU per-subject rounding accounted for ${f(rounded)} differences. Tung Wah's published comparison omits Applied Learning and accounted for ${f(twc)}. Each difference was recalculated on the matching basis.`, "");
  } else {
    subjectChecks.push("Run `npm run audit:cohort:2026` to include the comparison of both builds.", "");
  }
}
const missing = missingSweeps(academic, cycle);
if (requireAll && missing.length) {
  throw new Error("Missing or outdated verification results. Run " + missing.join(", ") + ".");
}
const lines = [
  `# ${cycle} programme verification`, "",
  `The ${suite} run used ${profiles.seeds.length} seed${profiles.seeds.length === 1 ? "" : "s"} and ${f(profiles.profiles)} samples (${f(profiles.distinctProfiles)} distinct profiles) across ${data.length} programmes. Each of the ${f(profiles.pairs)} pairs ran in both input orders. Data version ${version}.`, "",
  `- ${profiles.differences} score or eligibility differences after reversing grade order`,
  `- ${profiles.gaps.length} programmes missing either a passing or failing example`,
  `- ${f(b.systematicCases)} systematic cases covering ${b.patterns} eligibility routes, ${b.failed} failures and ${b.unresolved} unresolved programmes`,
  `- ${b.independentCases} targeted cases across ${b.independentlyChecked} programmes`, "",
  "The random samples cover a subset of possible combinations. A seed selects a repeatable stream. Lowering one grade at a time tests the thresholds of each encoded route. Observing a weight during scoring shows that the calculation uses it. Checking transcription accuracy requires separate source comparisons.", "",
  "| Profile group | Samples | Distinct within group |", "|---|---:|---:|",
  ...Object.entries(profiles.groups).map(([g, n]) => `| ${g} | ${f(n)} | ${f(profiles.distinctByGroup[g])} |`), "",
  `Profiles with identical grades and retaken subjects count once, regardless of input order. A profile can appear in several groups. Across all groups, ${f(profiles.profiles - profiles.distinctProfiles)} samples repeated a profile.`, "",
  ...subjectChecks,
  "## Weight coverage", "",
  "| Calculation | Programmes | Fixed weights | Best-of pools | Members of pools | HKUST steps | Direct HKUST weights | Interchangeable weights |",
  "|---|---:|---:|---:|---:|---:|---:|---:|",
];
let missed = 0;
for (const [name, w] of [["Comparison or sole score", weights.summary], ["Separate entry score", weights.entrySummary]]) {
  if (!w?.programmes) continue;
  const fmt = (n, total) => total ? `${f(n)}/${f(total)}` : "—";
  lines.push(`| ${name} | ${w.programmes} | ${fmt(w.reached, w.total)} | ${fmt(w.observedPools, w.pools)} | ${fmt(w.observedPoolSubjects, w.poolSubjects)} | ${fmt(w.observedHkustSteps, w.hkustSteps)} | ${fmt(w.observedHkustWeights, w.hkustWeights)} | ${w.interchangeableHkustWeights ?? 0} |`);
  missed += w.total - w.reached + w.pools - w.observedPools + w.poolSubjects - w.observedPoolSubjects
    + w.hkustSteps - w.observedHkustSteps + w.hkustWeights - w.observedHkustWeights - w.interchangeableHkustWeights;
}
lines.push("", "An interchangeable HKUST weight occurs in equivalent formula positions. The same subject and multiplier were observed in another equivalent position. Direct observations and ties are counted separately. Fixed weights and formula positions can describe the same contribution, including HKUST core subjects. Do not add the columns.", "");
const format = items => items.length ? `${items.filter(v => v.observed).length}/${items.length}` : "—";
const table = [], review = [], archived = [];
let explained = 0;
for (const code of Object.keys(profiles.programmes).sort()) {
  const p = profiles.programmes[code];
  const r = boundaries.programmes[code];
  const coverage = weights.programmes[code];
  if (r.sourceReview) review.push(`- **${code}** ${r.sourceReview.unresolved}`);
  for (const view of [coverage, coverage.entry].filter(Boolean)) {
    const fixed = view.weights;
    // The legacy data also preserves historical display fields. Report
    // those gaps separately. Never credit them as observed positions.
    const legacySlots = cycle === "2026" && view.hkustSteps?.length;
    for (const reason of new Set(Object.values(fixed).map(v => v.reason).filter(Boolean))) {
      const names = Object.keys(fixed).filter(key => fixed[key].reason === reason);
      const recorded = (legacySlots && reason === "check slot-specific weights") ||
        (cycle === "2026" && code === "JS3160" && reason === "outside subject registry");
      if (recorded) explained += names.filter(n => !fixed[n].observed).length;
      (recorded ? archived : review).push(`- **${code}, ${view.year}** ${reason} (${names.join(", ")})`);
    }
    for (const pool of view.pools) {
      const missing = Object.keys(pool.subjects).filter(k => !pool.subjects[k].observed);
      if (!pool.observed || missing.length) {
        if (legacySlots) explained += Number(!pool.observed) + missing.length;
        (legacySlots ? archived : review).push(`- **${code}, ${view.year}** Pool of ${pool.rule.count} at ×${pool.rule.weight} (${missing.join(", ")})`);
      }
    }
  }
  table.push(`| ${code} | ${f(p.eligible)} | ${f(p.ineligible)} | ${f(p.bonus)} | ${f(p.retake)} | ${format(Object.values(coverage.weights))} | ${format(coverage.pools)} | ${format(Object.values(coverage.entry?.weights ?? {}))} | ${format(coverage.entry?.pools ?? [])} | ${r.independent.length} | ${p.differences} |`);
}
if (review.length) lines.push("## Items to review", "", ...review, "");
if (archived.length) lines.push("## Archived weights outside the active calculation", "",
  "The totals retain all published fields. HKUST uses the ordered positions checked separately above. Its older flat weights and pools remain available for year comparisons. JS3160 also lists retired Applied Learning courses that cannot be selected.", "", ...archived, "");
lines.push("## Programme results", "",
  "Bonus includes positive partial replacements. Retake counts results with a recorded deduction. A dash means no such weight or pool is listed.", "",
  "| Programme | Eligible | Ineligible | Bonus | Retake | Fixed | Pools | Entry fixed | Entry pools | Source cases | Order differences |",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|", ...table, "");
const filename = suite === "standard" ? "coverage.md" : `coverage-${suite}.md`;
writeFileSync(new URL(filename, dir), lines.join("\n"));
const passed = profiles.pass && !b.failed && !b.unresolved && missed === explained;
const html = filename.replace(".md", ".html");
writeFileSync(new URL(html, dir), renderCoverage({ cycle, version, data, profiles, boundaries, weights, academic, passed, missing }));
console.log(`Wrote ${verificationDir}/${filename} and ${html}`);
if (!passed) process.exitCode = 1;
