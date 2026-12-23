// node scripts/audit_boundaries.mjs
// Systematic cases probe the encoded 2026 rules. Handwritten cases below
// independently check selected thresholds against archived admissions sources.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildDefines } from "./utils/build_defines.mjs";
import { cycle, runtime } from "./utils/runtime_data.mjs";

const root = new URL("../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
if (String(cycle) !== "2026") throw new Error("Review the 2026 boundary cases for the new admissions cycle");
const data = read(runtime.programmes);
const byCode = new Map(data.map(p => [p.jupas_code, p]));
if (!data.length || byCode.size !== data.length) throw new Error("Empty dataset or duplicate programme codes");

const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL("src/lib/", root)),
    contents: 'export { buildProgrammeResult } from "./results"; export { checkEligibility } from "./calculator";',
  },
  bundle: true, write: false, platform: "node", format: "esm", define: buildDefines,
});
const { buildProgrammeResult, checkEligibility } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);
const registry = read("data/raw/subjects.canonical.json");
const [chi, eng, math, csd] = registry.core;
const { module_1: m1, module_2: m2 } = registry.math_extended;
const core = (c, e, m) => ({ [chi]: c, [eng]: e, [math]: m, [csd]: "A" });
const lower = { A: "U", 2: "1", 3: "2", 4: "3", 5: "4", "5*": "5", "5**": "5*" };
const levels = ["U", "1", "2", "3", "4", "5", "5*", "5**"];

// Use exactly two distinct electives. Enumerating both possible assignments
// independently lets us avoid witnesses that also satisfy an alternative route.
function choices(pool) {
  if (pool.count !== 1) return [];
  if (pool.subjects.some(s => ["Any", "*", "CategoryA"].includes(s))) return registry.category_a;
  return pool.subjects;
}
function meets(grades, rule, a, b) {
  const enough = (subject, grade) => levels.indexOf(grades[subject]) >= levels.indexOf(grade);
  const fits = (subject, pool) => choices(pool).includes(subject) && enough(subject, pool.grade);
  return grades[csd] === "A" && enough(chi, rule.chi) && enough(eng, rule.eng)
    && enough(math, rule.math.replace(/\^$/, ""))
    && ((fits(a, rule.elect1) && fits(b, rule.elect2)) || (fits(b, rule.elect1) && fits(a, rule.elect2)));
}

function witness(rule, patterns) {
  for (const a of choices(rule.elect1)) {
    for (const b of choices(rule.elect2)) {
      // Keep witnesses on standalone subjects. A combined science can
      // overlap the separately submitted science and mask a missing slot.
      if ([a, b].some(s => s.startsWith("Combined Science:") || s === "Integrated Science")) continue;
      if (a === b || ([a, b].includes(m1) && [a, b].includes(m2))) continue;
      const grades = {
        ...core(rule.chi, rule.eng, rule.math.replace(/\^$/, "")),
        [a]: rule.elect1.grade, [b]: rule.elect2.grade,
      };
      if (!meets(grades, rule, a, b) || patterns.some(r => r !== rule && meets(grades, r, a, b))) continue;
      const below = Object.entries(grades).map(([subject, grade]) => ({
        subject, grades: { ...grades, [subject]: lower[grade] },
      }));
      if (below.every(test => test.grades[test.subject] && !patterns.some(r => meets(test.grades, r, a, b)))) {
        return { grades, below };
      }
    }
  }
}

const failures = [];
const programmes = {};
const summary = {
  programmes: data.length, patterns: 0, coreBoundaries: 0, electiveBoundaries: 0,
  systematicCases: 0, independentCases: 0, independentlyChecked: 0, observed: 0, unresolved: 0, failed: 0,
  sourceReviews: 0,
};

function check(code, label, grades, expected, expectedScore, expectedSubjectPass) {
  const programme = byCode.get(code);
  if (!programme) throw new Error("Missing programme " + code);
  const { eligibility, calculation } = buildProgrammeResult(programme, grades);
  const actual = { eligible: eligibility.eligible, score: calculation.totalScore };
  if (expectedSubjectPass !== undefined) {
    actual.subjectPass = checkEligibility(grades, programme.min_requirements_2026, programme).eligible;
  }
  if (actual.eligible !== expected || (expectedScore !== undefined && actual.score !== expectedScore)
    || actual.subjectPass !== expectedSubjectPass) {
    failures.push({ code, label, grades, expected, expectedScore, expectedSubjectPass, actual,
      details: eligibility.details });
    programmes[code].status = "failed";
  }
  return actual;
}

for (const p of data) {
  const code = p.jupas_code;
  const report = programmes[code] = { status: "observed", patterns: [], independent: [], unresolved: [] };
  const req = p.min_requirements_2026;
  const patterns = [req, ...(req?.alternatives ?? [])];
  for (const [i, rule] of patterns.entries()) {
    const label = i ? "alternative " + i : "base";
    if (!rule?.elect1 || !rule.elect2 || rule.csd !== "A" || (p.extra_eligibility && code !== "JS4502")) {
      report.unresolved.push(label + ": unsupported requirement shape");
      continue;
    }
    const sample = witness(rule, patterns);
    if (!sample) {
      report.unresolved.push(label + ": no isolated pair of electives");
      continue;
    }
    // A single passing profile supplies the at-minimum side for all six
    // comparisons. Each negative profile lowers exactly one grade by one step.
    // JS4502's six-subject total gate blocks the minimum grades alone, so
    // check the subject rules separately as well as the final eligibility.
    const gps = code === "JS4502";
    const at = check(code, label + " at minima", sample.grades, !gps, undefined, gps ? true : undefined);
    const below = {};
    for (const test of sample.below) {
      below[test.subject] = check(code, label + " below " + test.subject, test.grades, false, undefined,
        gps ? false : undefined).eligible;
    }
    report.patterns.push({ label, grades: sample.grades, at, below });
    summary.patterns++;
    summary.coreBoundaries += 4;
    summary.electiveBoundaries += 2;
    summary.systematicCases += sample.below.length + 1;
  }
}

// These literal inputs and expectations never read the unified requirements.
function fixture(code, source, grades, expected, score) {
  const actual = check(code, source, grades, expected, score);
  const report = programmes[code];
  report.independent.push({ source, grades, expected, expectedScore: score, actual });
  summary.independentCases++;
}

const cuhk = "Reference(2026)/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf";
const hku = "Reference(2026)/HKU/HKU-JUPAS-Admissions-Information-2026.pdf";
const city = "Reference(2026)/CityU/2026_JUPAS_EntranceRequirements.pdf#page=4";
// CU Medicine confirms ≥40. The PDF on p.10 draws the underline separately.
const gpsSource = "https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/programme-and-admission/mbchb-and-gps/admissions/jupas";
const gps = { ...core("5**", "5**", "5**"), Biology: "5**", Chemistry: "5*", Physics: "5*" };
fixture("JS4502", gpsSource, { ...gps, Physics: "5" }, false, 39);
fixture("JS4502", gpsSource, gps, true, 40);
fixture("JS4502", gpsSource, { ...gps, Physics: "5**" }, true, 41);
fixture("JS4502", cuhk + "#page=10", { ...gps, [csd]: "U" }, false, 40);

function thresholds(code, source, grades, subjects) {
  fixture(code, source, grades, true);
  for (const subject of subjects) fixture(code, source, { ...grades, [subject]: lower[grades[subject]] }, false);
}
thresholds("JS4254", cuhk + "#page=3", { ...core("4", "5", "4"), Biology: "3", Economics: "3" }, [chi, eng, math]);
thresholds("JS4733", cuhk + "#page=8", { ...core("3", "4", "5"), Physics: "4", [m2]: "5" }, [math, "Physics", m2]);
thresholds("JS4238", cuhk + "#page=3", { ...core("3", "3", "3"), [m1]: "5", History: "3" }, [math, m1]);
thresholds("JS6406", hku + "#page=5", { ...core("4", "5", "3"), Economics: "3", History: "3" }, [chi, eng, math]);
thresholds("JS6729", hku + "#page=6", { ...core("3", "3", "4"), [m1]: "4", Economics: "3" }, [math, m1]);
thresholds("JS1202", city, { ...core("3", "3", "2"), Chemistry: "3", Biology: "3" }, [math, "Chemistry", "Biology"]);
thresholds("JS1202", city, { ...core("3", "3", "3"), Chemistry: "3", History: "3" }, [math, "Chemistry"]);

// The archived calculator's JS1202 Chemistry pool names a legacy science
// combination without Chemistry. Neither the entry PDF nor the JUPAS listing
// specifies substitutions. Record the behaviour without asserting a policy.
const combinations = registry.category_a.filter(s => s.startsWith("Combined Science:"));
programmes.JS1202.sourceReview = {
  sources: [city, "Reference(2026)/CityU/CityU_2026_Data.json", "data/raw/jupas_programme_details_2026.json"],
  unresolved: "Which Combined Science subjects may substitute for Chemistry on either route?",
  observations: combinations.flatMap(subject => ["2", "3"].map(level => {
    // Economics isolates the Mathematics 3 route. ICT qualifies for the Mathematics 2 route.
    const second = level === "2" ? registry.aliases.ICT : "Economics";
    const grades = { ...core("3", "3", level), [subject]: "3", [second]: "3" };
    return { grades, eligible: buildProgrammeResult(byCode.get("JS1202"), grades).eligibility.eligible };
  })),
};

for (const report of Object.values(programmes)) {
  if (report.sourceReview) summary.sourceReviews++;
  if (report.status !== "failed") {
    if (report.unresolved.length) report.status = "unresolved";
    else if (report.independent.length) report.status = "independentlyChecked";
  }
  summary[report.status]++;
}

const dir = new URL("build/verification/", root);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("boundaries.json", dir), JSON.stringify({
  cycle, summary,
  scope: {
    observed: "Each encoded route at all six minima and one grade below each. One elective pair per route.",
    independentlyChecked: "Additional source-based examples listed under independent. These check selected rules only.",
    unresolved: "No isolated witness for at least one route.",
    sourceReviews: "Unverified published policy, tracked separately from boundary outcomes.",
    failed: "At least one eligibility or score expectation disagrees with production.",
  },
  failures, programmes,
}, null, 2) + "\n");
console.log("Eligibility boundaries", summary);
if (failures.length || summary.unresolved) {
  for (const f of failures) console.error(f.code, f.label, f.actual, "expected", f.expected, f.expectedScore);
  process.exitCode = 1;
}
