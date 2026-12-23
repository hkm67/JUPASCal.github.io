// node scripts/audit_student_profiles.mjs [profile-count] [uint32-seed] [--check-order] [--stratified] [--report file.json]
// Exercise the worker's production calculation path. Checks internal consistency,
// not whether each institution's published rules were transcribed correctly.
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createStratifiedSampler } from "./utils/profile_strata.mjs";
import { fileURLToPath } from "node:url";
import { buildDefines } from "./utils/build_defines.mjs";
import { cycle, runtime } from "./utils/runtime_data.mjs";
import { auditFingerprint } from "./utils/scoring_inputs.mjs";

const root = new URL("../", import.meta.url);
const fingerprint = auditFingerprint(cycle, "profiles");
const payload = readFileSync(new URL(runtime.programmes, root), "utf8");
const programmes = JSON.parse(payload);
const version = createHash("sha1").update(payload).digest("hex").slice(0, 12);
if (!programmes.length) throw new Error("Empty programme dataset");
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL("src/lib/", root)),
    contents: `
      export { buildProgrammeResult } from "./results";
      export { entryPolicy, scoringBasisYear } from "./scoreBasis";
      export { categoryCLevelOptions } from "./categoryC";
      export * from "./subjects";
    `,
  },
  bundle: true, write: false, platform: "node", format: "esm", define: buildDefines,
});
const engine = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const {
  buildProgrammeResult, categoryCLevelOptions, CORE_SUBJECTS, CAT_A_SUBJECTS,
  CAT_B_SUBJECTS, CAT_C_SUBJECTS, DSE_GRADES, APL_GRADES, M1_SUBJECT, M2_SUBJECT,
} = engine;

// The optional, slower diagnostic checks grade-entry order independently.
const { values, positionals: args } = parseArgs({
  allowPositionals: true,
  options: { "check-order": { type: "boolean" }, stratified: { type: "boolean" }, report: { type: "string" } },
});
const checkOrder = values["check-order"];
const count = Number(args[0] ?? 3000);
const seed = Number(args[1] ?? 20261222);
if (args.length > 2 || !Number.isSafeInteger(count) || count < 1 || seed !== (seed >>> 0)) {
  throw new Error("Expected positive profile count and unsigned 32-bit seed");
}
let state = seed;
function pick(options) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return options[Math.floor(state / 2 ** 32 * options.length)];
}

const [chinese, english, math, csd] = CORE_SUBJECTS;
const levels = DSE_GRADES.filter(Boolean);
const aplLevels = APL_GRADES.filter(Boolean);
const boundary = { [chinese]: "3", [english]: "3", [math]: "2", [csd]: "A", Biology: "3", Chemistry: "3" };
const fixed = [
  {}, boundary, { ...boundary, [csd]: "U" }, { ...boundary, [english]: "2" },
  ...levels.map(grade => ({ ...boundary, [chinese]: "5", [english]: "5", [math]: "5", Biology: "5", Physics: "5", Chemistry: grade })),
];
const science = /^(Combined Science|Integrated Science|Biology|Chemistry|Physics)/;
const combined = /^(Combined Science|Integrated Science)/;
function student(index) {
  if (index < fixed.length) return { grades: fixed[index], retaken: [] };
  const grades = { [chinese]: pick(levels), [english]: pick(levels), [math]: pick(levels), [csd]: index % 23 ? "A" : "U" };
  // Keep science streams mutually exclusive, and select only one T&L option.
  let pool = CAT_A_SUBJECTS;
  // In 2027, four core subjects leave at most four electives from A/B/C.
  // M1 or M2 is part of Mathematics. Keep the 2026 sequence replayable.
  const extra = Number(index % 5 === 0) + Number(index % 10 === 0) + Number(index % 7 === 0);
  const electives = cycle === "2027" ? Math.min(4 - extra, pick([1, 2, 2, 3, 3, 4])) : pick([2, 2, 3, 3, 4]);
  for (let n = 0; n < electives; n++) {
    const subject = pick(pool);
    grades[subject] = pick(levels);
    pool = pool.filter(s => s !== subject
      && !(science.test(subject) && combined.test(s))
      && !(combined.test(subject) && science.test(s))
      && !(subject.startsWith("Technology and Living") && s.startsWith("Technology and Living")));
  }
  if (index % 3 === 1) grades[M1_SUBJECT] = pick(levels);
  if (index % 3 === 2) grades[M2_SUBJECT] = pick(levels);
  if (index % 5 === 0) {
    const first = pick(CAT_B_SUBJECTS);
    grades[first] = pick(aplLevels);
    if (cycle === "2027" && index % 10 === 0) {
      grades[pick(CAT_B_SUBJECTS.filter(s => engine.courseIdentity(s) !== engine.courseIdentity(first)))] = pick(aplLevels);
    }
  }
  if (index % 7 === 0) {
    const language = pick(CAT_C_SUBJECTS);
    grades[language] = pick(categoryCLevelOptions(language));
  }
  if (index % 11 === 0) delete grades[pick(CORE_SUBJECTS)];
  const retaken = index % 4 === 0 ? [pick(Object.keys(grades).filter(s => s !== csd))] : [];
  return { grades, retaken };
}

function checkScore(calculation, programme, grades, original) {
  const { totalScore, selected, retakePenalty } = calculation;
  if (!Number.isFinite(totalScore) || totalScore < 0) throw new Error("Invalid score");
  const seen = new Set();
  let sum = 0;
  for (const item of selected) {
    const { subject, grade, weightedScore } = item;
    if (!item.used || seen.has(subject) || !grade || grade === "U" || grade !== grades[subject]) {
      throw new Error("Invalid or duplicate selection: " + subject);
    }
    if (!Number.isFinite(weightedScore) || weightedScore < 0) throw new Error("Invalid contribution: " + subject);
    if (programme.apl_bonus_only && CAT_B_SUBJECTS.includes(subject) && !item.isBonus) throw new Error("ApL counted as regular subject");
    if (programme.institution === "HKUST" && item.isBonus && item.basePoints < 3) throw new Error("HKUST bonus below minimum");
    seen.add(subject);
    sum += weightedScore;
  }
  // HKU deductions are already applied to individual rows. CUHK deducts once
  // at total level. Displayed score and deduction are rounded to 3 decimals.
  if (retakePenalty?.scope === "admission_score") sum -= retakePenalty.deducted;
  if (Math.abs(sum - totalScore) > 0.001001) throw new Error(`Contributions ${sum} vs score ${totalScore}`);
  if (original && programme.retake?.penalty) {
    if (totalScore > original.totalScore || Math.abs(original.totalScore - totalScore - (retakePenalty?.deducted ?? 0)) > 0.001001) {
      throw new Error("Invalid retake deduction");
    }
    if (original.selected.length !== seen.size || original.selected.some(s => !seen.has(s.subject))) throw new Error("Retake changed selection");
  } else if (retakePenalty) throw new Error("Unexpected retake deduction");
  if (seen.has(csd) && seen.has(engine.LS_SUBJECT)) throw new Error("CSD and Liberal Studies double counted");
  if (cycle === "2027") {
    let languages = 0, applied = 0;
    for (const subject of seen) {
      if (CAT_C_SUBJECTS.includes(subject)) languages++;
      if (CAT_B_SUBJECTS.includes(subject)) applied++;
    }
    if (languages > (programme.category_c_max ?? 1) || applied > (programme.apl_max ?? 1)) {
      throw new Error("Too many languages or Applied Learning results");
    }
  }
  if (cycle === "2027" && calculation.allCandidates.some(c => c.used !== seen.has(c.subject))) {
    throw new Error("The displayed contribution breakdown disagrees with the selection");
  }
}

function check(programme, grades, retaken) {
  const { calculation, entryCalculation, eligibility, comparisons, band } = buildProgrammeResult(programme, grades, retaken);
  const { totalScore, selected, retakePenalty } = calculation;
  if (eligibility.eligible !== eligibility.details.every(d => d.pass)) throw new Error("Inconsistent eligibility");
  const policy = cycle === "2027" ? engine.entryPolicy(programme) : programme;
  const original = retaken.length && (programme.retake?.penalty || policy.retake?.penalty)
    ? buildProgrammeResult(programme, grades) : null;
  checkScore(calculation, cycle === "2027" && engine.scoringBasisYear(programme) === "2027" ? policy : programme, grades, original?.calculation);
  if (entryCalculation) checkScore(entryCalculation, policy, grades, original?.entryCalculation);
  if (programme.entry_score_differs && !entryCalculation) throw new Error("Missing separate entry score");
  if ((band === "no-score") !== (comparisons.length === 0)) throw new Error("Inconsistent benchmark band");
  for (const { score, delta, percent } of comparisons) {
    if (!Number.isFinite(percent) || score <= 0 || delta !== totalScore - score || Math.abs(percent * score / 100 - delta) > 1e-8) {
      throw new Error("Invalid benchmark comparison");
    }
  }
  return { totalScore, entryTotal: entryCalculation?.totalScore, eligible: eligibility.eligible,
    bonus: selected.some(s => s.isBonus && s.weightedScore > 0), retake: Boolean(retakePenalty) };
}

// Same inputs as the spreadsheet regression. JS3004 can keep a Level 4
// subject for the bonus. JS4601 keeps Economics over a lower grade at ×1.5.
const spreadsheetCases = JSON.parse(readFileSync(new URL("scripts/score_ties.json", root), "utf8"));
const orderCases = [
  ...spreadsheetCases.flatMap(c => [c.code, ...(c.also ?? [])].map(code => ({ ...c, code }))),
  // Missing Maths and no qualifying science. No bonus while slots are unfilled.
  { code: "JS5220", expected: 23, grades: {
    [chinese]: "4", [english]: "5**", [math]: "U", [csd]: "A", History: "2", "Chinese History": "2", [M2_SUBJECT]: "1",
  } },
  // M2 at 2 × 1.5 ties ICT at 3 × 1. Only ICT can earn the extra 1.125.
  { code: "JS5312", expected: 43.13, grades: {
    [chinese]: "5", [english]: "5", [math]: "5*", [csd]: "A", Biology: "5**",
    "Information and Communication Technology": "3", Music: "2", [M2_SUBJECT]: "2",
  } },
  // English and Chinese History tie. Select in registry order before deducting.
  { code: "JS6107", expected: 21.4, retaken: [english], grades: {
    [chinese]: "2", [english]: "1", [math]: "5*", [csd]: "A", "Combined Science: Biology + Physics": "5",
    History: "3", Geography: "3", "Chinese History": "1",
  } },
];
// HKU's 2025 weighting table 9 gives M1 and M2 ×2 in the best four.
const legacyCases = [
  ...orderCases,
  ...[M1_SUBJECT, M2_SUBJECT].map(module => ({ code: "JS6602", expected: 53, grades: {
    [chinese]: "3", [english]: "4", [math]: "4", [csd]: "A", [module]: "5**",
    Chemistry: "4", Biology: "3", Physics: "3",
  } })),
];
// Use year-specific expectations. CityU's 2027 formula now requires
// Chi + Eng × 1.25 + Maths × 1.5 and the two best qualifying electives.
const currentCases = [
  // HKMU's four elective positions can include two distinct ApL courses
  // and two distinct languages. Their best five total 7 + 7 + 4 + 4 + 3.
  { code: "JS9210", expected: 25, grades: {
    [chinese]: "3", [english]: "3", [math]: "3", [csd]: "A",
    "AI and Robotics": "Attained with Distinction (II)", "Child Care and Education": "Attained with Distinction (II)",
    [CAT_C_SUBJECTS.find(s => s.startsWith("French:"))]: "C2",
    [CAT_C_SUBJECTS.find(s => s.startsWith("Japanese:"))]: "N1",
  } },
  // 62.25 × 95% = 59.1375. Match decimal half-up rounding in the workbook.
  { code: "JS4252", expected: 59.138, retaken: [chinese, english, M2_SUBJECT], grades: {
    [chinese]: "5**", [english]: "5**", [math]: "5**", [csd]: "A", [M2_SUBJECT]: "5**",
    Chemistry: "5*", Physics: "5", Biology: "4",
  } },
  ...orderCases.filter(c => c.code !== "JS6107").map(c => {
    if (c.code.startsWith("JS105")) return { ...c, expected: c.case === "m1" ? 35 : 32.75 };
    return c;
  }),
  { code: "JS6456", expected: 25.2, retaken: [english], grades: {
    [chinese]: "3", [english]: "3", [math]: "3", [csd]: "A", Biology: "5", Chemistry: "5", Physics: "5", History: "3",
  } },
  { code: "JS4501", expected: 22.5, grades: {
    [chinese]: "3", [english]: "5**", [math]: "3", [csd]: "A", Biology: "3", "Physical Education": "4", [M1_SUBJECT]: "5",
  } },
];
for (const { code, grades, expected, retaken = [] } of cycle === "2027" ? currentCases : legacyCases) {
  const programme = programmes.find(p => p.jupas_code === code);
  for (const input of [grades, Object.fromEntries(Object.entries(grades).reverse())]) {
    const result = check(programme, input, retaken);
    if (result.totalScore !== expected) throw new Error(`${code}: expected ${expected}, got ${result.totalScore}`);
  }
}

// Count each original profile once. Reversed runs and fixed regression cases
// are diagnostics, so they never inflate per-programme coverage.
const sample = values.stratified
  ? createStratifiedSampler(engine, pick, n => student(n + fixed.length))
  : index => ({ ...student(index), group: "legacy" });
const groups = {};
const profileIds = {};
const coverage = Object.fromEntries(programmes.map(p => [p.jupas_code, {
  eligible: 0, ineligible: 0, bonus: 0, retake: 0, zeroScore: 0, differences: 0,
}]));
const orderIssues = new Set();
let differences = 0;
let eligibleDifferences = 0;
console.log(`Seed ${seed}, ${count} profiles × ${programmes.length} programmes`);
for (let index = 0; index < count; index++) {
  const { grades, retaken, group } = sample(index);
  groups[group] = (groups[group] ?? 0) + 1;
  if (values.report) {
    // Grade entry order and the sample group are irrelevant to identity.
    const key = JSON.stringify([Object.entries(grades).sort(), [...retaken].sort()]);
    (profileIds[group] ??= []).push(createHash("sha256").update(key).digest("base64url"));
  }
  const reversed = checkOrder && Object.fromEntries(Object.entries(grades).reverse());
  for (const programme of programmes) {
    try {
      const first = check(programme, grades, retaken);
      const counters = coverage[programme.jupas_code];
      counters[first.eligible ? "eligible" : "ineligible"]++;
      if (first.bonus) counters.bonus++;
      if (first.retake) counters.retake++;
      if (first.totalScore === 0) counters.zeroScore++;
      if (!checkOrder) continue;
      const second = check(programme, reversed, retaken);
      if (first.totalScore !== second.totalScore || first.eligible !== second.eligible || first.entryTotal !== second.entryTotal) {
        differences++;
        counters.differences++;
        if (first.eligible || second.eligible) eligibleDifferences++;
        const code = programme.jupas_code;
        if (!orderIssues.has(code)) console.error(JSON.stringify({ index, code, grades, retaken, first, reversed: second }));
        orderIssues.add(code);
      }
    } catch (error) {
      console.error(JSON.stringify({ seed, index, code: programme.jupas_code, grades, retaken }));
      throw error;
    }
  }
}
if (values.report !== undefined) {
  writeFileSync(values.report, JSON.stringify({ cycle, version, fingerprint, seed, count, groups, profileIds, programmes: coverage, differences }) + "\n");
}
if (differences) {
  console.error(`FAIL — reversing grade order changed ${differences} results across ${orderIssues.size} programmes (${eligibleDifferences} eligible)`);
  process.exitCode = 1;
} else {
  console.log(`PASS — ${(count * programmes.length).toLocaleString("en-US")} profile/programme pairs`);
}
