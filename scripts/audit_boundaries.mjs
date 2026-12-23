// node scripts/audit_boundaries.mjs
// Systematic cases probe the selected cycle's rules. Handwritten cases below
// independently check selected thresholds against archived admissions sources.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildDefines } from "./utils/build_defines.mjs";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { auditFingerprint } from "./utils/scoring_inputs.mjs";

const root = new URL("../", import.meta.url);
const fingerprint = auditFingerprint(cycle, "boundaries");
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const requirementKey = "min_requirements_" + cycle;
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

// Generate witnesses from standalone Category A subjects and extended
// mathematics. Combined Science may overlap an individual science. Restricting
// the systematic probes avoids that ambiguity. Other electives get fixtures.
const coreKeys = { chi, eng, math, csd };
const standalone = registry.category_a.filter(s => !s.startsWith("Combined Science:") && s !== "Integrated Science");
const modules = [m1, m2, registry.math_extended.combined];

function route(rule, programme) {
  if (!rule?.chi || !rule.eng || !rule.elect1 || (rule.csd && rule.csd !== "A")) return;
  if (cycle === "2026" && programme.jupas_code !== "JS8507" && (!rule.math || !rule.csd ||
      (!rule.elect2 && !/^JSS[ACHTVWY]/.test(programme.jupas_code)))) return;
  const required = {};
  for (const [key, subject] of Object.entries(coreKeys)) {
    if (!rule[key]) continue; // JS8507 can omit Maths, CSD, or both.
    const grade = rule[key].replace(/\^$/, "");
    if (!lower[grade]) return;
    required[subject] = grade;
  }
  const slots = [];
  for (const pool of [rule.elect1, rule.elect2].filter(Boolean)) {
    if (!Array.isArray(pool.subjects) || ![1, 2, 3].includes(pool.count) || !lower[pool.grade]) return;
    const allowed = new Set();
    for (const subject of pool.subjects) {
      if (["Any", "*", "CategoryA"].includes(subject)) {
        for (const s of standalone) allowed.add(s);
        if (subject !== "CategoryA") allowed.add(registry.math_extended.combined);
      } else if (standalone.includes(subject) || modules.includes(subject)) {
        allowed.add(subject);
      }
    }
    if (allowed.delete(registry.math_extended.combined)) {
      allowed.add(m1);
      allowed.add(m2);
    }
    if (pool.exclude_m1_m2 || programme.allow_m1_m2 === false) {
      allowed.delete(m1);
      allowed.delete(m2);
    }
    for (let i = 0; i < pool.count; i++) slots.push({ allowed, grade: pool.grade });
  }
  if (slots.length > 3) return;
  return { required, slots };
}

// This small independent matcher checks at most six orderings of the
// witness's electives, without calling the app's matching implementation.
function meets(grades, route) {
  const enough = (subject, grade) => grade === "A" ? grades[subject] === "A"
    : levels.indexOf(grades[subject]) >= levels.indexOf(grade);
  if (!Object.entries(route.required).every(([s, g]) => enough(s, g))) return false;
  function matches(index, available) {
    if (index === route.slots.length) return true;
    const slot = route.slots[index];
    return available.some(s => slot.allowed.has(s) && enough(s, slot.grade)
      && matches(index + 1, available.filter(other => other !== s)));
  }
  return matches(0, Object.keys(grades).filter(s => !registry.core.includes(s)));
}

function witness(rule, patterns) {
  function search(index, grades) {
    if (index < rule.slots.length) {
      const slot = rule.slots[index];
      for (const subject of slot.allowed) {
        if (grades[subject] || (modules.includes(subject) && (grades[m1] || grades[m2]))) continue;
        const sample = search(index + 1, { ...grades, [subject]: slot.grade });
        if (sample) return sample;
      }
      return;
    }
    if (!meets(grades, rule) || patterns.some(r => r !== rule && meets(grades, r))) return;
    const below = Object.entries(grades).map(([subject, grade]) => ({
      subject, grades: { ...grades, [subject]: lower[grade] },
    }));
    if (below.every(test => !patterns.some(r => meets(test.grades, r)))) return { grades, below };
  }
  return search(0, rule.required);
}

const failures = [];
const programmes = {};
const summary = {
  programmes: data.length, patterns: 0, coreBoundaries: 0, electiveBoundaries: 0,
  systematicCases: 0, independentCases: 0, independentlyChecked: 0, observed: 0, unresolved: 0, failed: 0,
  sourceReviews: 0,
};

function check(code, label, grades, expected, expectedScore, expectedSubjectPass, retakenSubjects = []) {
  const programme = byCode.get(code);
  if (!programme) throw new Error("Missing programme " + code);
  const { eligibility, calculation } = buildProgrammeResult(programme, grades, retakenSubjects);
  const actual = { eligible: eligibility.eligible, score: calculation.totalScore };
  if (expectedSubjectPass !== undefined) {
    actual.subjectPass = checkEligibility(grades, programme[requirementKey], programme, retakenSubjects).eligible;
  }
  if (actual.eligible !== expected || (expectedScore !== undefined && actual.score !== expectedScore)
    || actual.subjectPass !== expectedSubjectPass) {
    failures.push({ code, label, grades, expected, expectedScore, expectedSubjectPass, actual,
      ...(retakenSubjects.length ? { retakenSubjects } : {}), details: eligibility.details });
    programmes[code].status = "failed";
  }
  return actual;
}

for (const p of data) {
  const code = p.jupas_code;
  const report = programmes[code] = { status: "observed", patterns: [], independent: [], unresolved: [] };
  const req = p[requirementKey];
  const patterns = [req, ...(req?.alternatives ?? [])].map(r => route(r, p));
  for (const [i, rule] of patterns.entries()) {
    const label = i ? "alternative " + i : "base";
    if (!rule || (p.extra_eligibility && code !== "JS4502")) {
      report.unresolved.push(label + ": unsupported requirement shape");
      continue;
    }
    const sample = witness(rule, patterns.filter(Boolean));
    if (!sample) {
      report.unresolved.push(label + ": no isolated elective assignment");
      continue;
    }
    // A single passing profile supplies the at-minimum side for all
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
    summary.coreBoundaries += Object.keys(rule.required).length;
    summary.electiveBoundaries += rule.slots.length;
    summary.systematicCases += sample.below.length + 1;
  }
}

// These literal inputs and expectations never read the unified requirements.
function fixture(code, source, grades, expected, score, retakenSubjects = []) {
  const actual = check(code, source, grades, expected, score, undefined, retakenSubjects);
  const report = programmes[code];
  report.independent.push({ source, grades, expected, expectedScore: score, actual,
    ...(retakenSubjects.length ? { retakenSubjects } : {}) });
  summary.independentCases++;
}

const cuhk = `Reference(${cycle})/CUHK/Useful-Information-for-JUPAS-Applicants-${cycle}.pdf`;
const hku = `Reference(${cycle})/HKU/HKU-JUPAS-Admissions-Information-${cycle}.pdf`;
const city = cycle === "2026" ? "Reference(2026)/CityU/2026_JUPAS_EntranceRequirements.pdf#page=4"
  : "Reference(2027)/CityU/CityUHK_2026.pdf#page=8";
// CU Medicine confirms ≥40. The PDF on p.10 draws the underline separately.
const gpsSource = "https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/programme-and-admission/mbchb-and-gps/admissions/jupas";
const gps = { ...core("5**", "5**", "5**"), Biology: "5**", Chemistry: "5*", Physics: "5*" };
fixture("JS4502", gpsSource, { ...gps, Physics: "5" }, false, 39);
fixture("JS4502", gpsSource, gps, true, 40);
fixture("JS4502", gpsSource, { ...gps, Physics: "5**" }, true, 41);
fixture("JS4502", cuhk + "#page=10", { ...gps, [csd]: "U" }, false, 40);
const mbchb = "https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/programme-and-admission/mbchb-and-gps/admissions/faq";
for (const code of ["JS4501", "JS4502"]) {
  const incomplete = { ...core("5", "5", "5"), Chemistry: "3", [m1]: "5" };
  fixture(code, mbchb, incomplete, false, 18);
  fixture(code, mbchb, { ...incomplete, Physics: "5" }, code === "JS4501", 25.5);
  fixture(code, mbchb, { ...incomplete, Physics: "5", [csd]: "U" }, false, 25.5);
  // Replace a sixth subject worth 6 points with a language. Medicine uses
  // its own scale, which can move JS4502 across the 40-point threshold.
  const { Physics, ...five } = gps;
  for (const [name, grade, points] of [
    ["Japanese", "N1", 6], ["Japanese", "N2", 5], ["Japanese", "N3", 4],
    ["French", "C2", 6], ["Korean", "Grade 5", 5], ["Urdu", "A++", 6], ["Urdu", "D", 3],
  ]) {
    const language = registry.category_c.find(subject => subject.startsWith(name + ":"));
    fixture(code, cuhk + "#page=10", { ...five, [language]: grade }, code === "JS4501" || points === 6, 34 + points);
  }
}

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

// The same three vocational English courses appear under an abbreviated
// "ApL" prefix in both PolyU tables. Check each title against the live UI key.
for (const title of ["English Communication", "English for Business Services", "English for Service Professionals"]) {
  const course = "Applied Learning (Vocational English) - " + title;
  const source = `Reference(2026)/PolyU/${Number(cycle) - 1}_JS3240_SW.pdf#page=1`;
  const grades = { ...core("3", "3", "3"), Biology: "3" };
  fixture("JS3240", source, { ...grades, [course]: "Attained" }, false, 96);
  fixture("JS3240", source, { ...grades, [course]: "Attained with Distinction (I)" }, true, 111);
  fixture("JS3240", source, { ...grades, [course]: "Attained with Distinction (II)" }, true, 116);
}

// HKUST's ∆ footnote governs elective eligibility. The sixth-subject
// bonus also accepts languages on programmes without that footnote.
const ustSource = cycle === "2026" ? "Reference(2026)/HKUST/ADMISSIONS-REQUIREMENTS-2026.pdf"
  : "Reference(2027)/HKUST/Admission_requirements_and_score_formulae.pdf";
const ustLanguage = registry.category_c.find(name => name.startsWith("Japanese:"));
if (cycle === "2027") {
  for (const [code, subject, level] of [["JS4550", "Biology", "3"], ["JS4601", "Physics", "3"],
                                        ["JS4648", "Geography", "4"]]) {
    const example = { ...core("4", "4", "4"), [subject]: level };
    for (const module of [m1, m2]) thresholds(code, cuhk, { ...example, [module]: "3" }, [subject, module]);
    fixture(code, cuhk, { ...example, [ustLanguage]: "N1" }, false);
  }
}
const listings = cycle === "2026" ? "data/raw/jupas_programme_details_2026.json" : "Reference(2027)/JUPAS/details_2027.json";
const providerScores = cycle === "2026" ? "Reference(2026)/SSSDP/af_2025_SSSDP.pdf" : "Reference(2027)/JUPAS/SSSDP_2026.pdf";
// Test the provider's entrance rules independently of the number of grades
// their scoring formula uses. HKMU-funded places have two elective slots.
const oneElective = core("3", "3", "3");
for (const p of data.filter(p => p.institution === "SSSDP" || p.institution === "HKMU")) {
  const code = p.jupas_code;
  const hkmu = code.startsWith("JSSU") || code.startsWith("JS9");
  fixture(code, listings, oneElective, false);
  fixture(code, listings, { ...oneElective, Biology: "3" }, !hkmu);
  if (hkmu) fixture(code, listings, { ...oneElective, Biology: "2", Physics: "2" }, true);
}
for (const code of ["JSSU40", "JSSU50"]) {
  fixture(code, listings, { ...oneElective, [ustLanguage]: "N1", "Health Care Practice": "Attained" }, false);
  fixture(code, listings, { ...oneElective, [m1]: "2", "Health Care Practice": "Attained" }, true);
}
for (const code of ["JS3337", "JS3648"]) {
  fixture(code, listings, { ...oneElective, Biology: "3", [ustLanguage]: "N1" }, false);
  fixture(code, listings, { ...oneElective, Biology: "3", [m1]: "3" }, true);
  fixture(code, listings, { ...oneElective, Biology: "3", Chemistry: "3", [ustLanguage]: "N1" }, true);
}
for (const subject of ["Integrated Science", "Combined Science: Biology + Chemistry",
                       "Combined Science: Biology + Physics", "Combined Science: Physics + Chemistry"]) {
  thresholds("JSST03", listings, { ...oneElective, [subject]: "3" }, [subject]);
}
fixture("JSST03", listings, { ...oneElective, "Health Care Practice": "Attained with Distinction (I)" }, true, 11);
fixture("JSST03", listings, { ...oneElective, "Health Care Practice": "Attained" }, false);
fixture("JSSC02", listings, { ...oneElective, [ustLanguage]: "N3" }, true, 9);
fixture("JSSC02", listings, { ...oneElective, "Health Care Practice": "Attained with Distinction (II)" }, false);
fixture("JSSH02", listings, { ...oneElective, [m1]: "5" }, false);
fixture("JSSV01", providerScores + "#page=9", { ...oneElective, History: "5", Chemistry: "5**" }, true, 18);
for (const code of ["JSSV09", "JSSV13", "JSSV14"]) {
  // The 2025 publication contains no multiplier. JSSV14 was new in 2026.
  const points = cycle === "2026" && code !== "JSSV14" ? 18 : 21;
  fixture(code, listings, { ...oneElective, "Physical Education": "5", History: "5**" }, true, points);
}
const ustCalculator = `Reference(${cycle})/HKUST/hkust_calculator.js`;
const science = { ...core("4", "4", "4"), Biology: "4", History: "4" };
fixture("JS5101", ustCalculator, { ...core("4", "4", "4"), History: "5**" }, false, 8);
fixture("JS5101", ustCalculator, science, true, 16);
fixture("JS5101", ustCalculator, { ...science, Economics: "5**" }, true, 21.5);
const ustAccepts = cycle === "2026" ? ["JS5411", "JS5812"] : ["JS5411", "JS5712", "JS5812"];
for (const p of data.filter(p => p.institution === "HKUST")) {
  fixture(p.jupas_code, ustSource, { ...core("5", "5", "5"), Physics: "5", [ustLanguage]: "N3" },
    ustAccepts.includes(p.jupas_code));
}
for (const code of ustAccepts) {
  fixture(code, ustSource, { ...core("5", "5", "5"), [ustLanguage]: "N1",
    [registry.category_c.find(name => name.startsWith("French:"))]: "C2" }, false);
}

if (cycle === "2026") {
  const hkuHistory = "Reference(2026)/HKU/af_2025_HKU.pdf";
  const languageAndModule = { ...core("4", "4", "4"), Biology: "3", [m1]: "5", [ustLanguage]: "N1" };
  for (const code of ["JS6004", "JS6418"]) fixture(code, hkuHistory + "#page=1", languageAndModule, true, 23.5);
  fixture("JS6248", hkuHistory + "#page=4", { ...languageAndModule, ...core("5", "5", "5") }, true, 30.5);
  fixture("JS6858", hkuHistory + "#page=3", { ...core("5**", "5**", "5**"), [m1]: "5**",
    Biology: "3", Economics: "5**", History: "5**" }, true, 65.5);
  fixture("JS4428", cuhk + "#page=5", { ...core("5", "5*", "5*"), Physics: "3", "Chinese History": "4" }, true, 36.375);
  fixture("JS4601", "Reference(2027)/CUHK/calculator_cases.json",
    { ...core("3", "4", "5"), Physics: "3", Economics: "5**", Geography: "5*", [m2]: "4" }, true, 39.5);
  fixture("JS3004", "Reference(2026)/PolyU/polyu_calculator.js", { ...core("5*", "5**", "5*"),
    Physics: "5**", "Business, Accounting and Financial Studies": "5*", [ustLanguage]: "N1" }, true, 342.25);
  fixture("JS5118", ustCalculator, { ...core("4", "5", "5**"), History: "3", Music: "2",
    Physics: "5**", "Tourism and Hospitality Studies": "5**" }, true, 43.13);
  const eduhkApL = "Reference(2026)/EdUHK/EdUHK_ApL_Recognition_and_Subject_Weightings.pdf";
  // Recalculated 2025 benchmarks use the same single premium as 2026 entry.
  // Exercise the actual displayed score with each side winning and a tie.
  for (const [code, subject, course, page] of [
    ["JS8007", "Economics", "AI in Business", 1],
    ["JS8013", "History", "Child Care and Development", 2],
  ]) {
    for (const [level, score] of [["3", 18], ["4", 19], ["5", 20.5]]) {
      fixture(code, eduhkApL + "#page=" + page, { ...core("3", "3", "3"),
        [subject]: level, [course]: "Attained with Distinction (II)" }, true, score);
    }
  }
  thresholds("JS7225", "Reference(2026)/LingU/Admission_Requirements_JUPAS_2026.pdf#page=2",
    { ...core("3", "3", "3"), History: "2", Physics: "2" }, [chi, eng, math, "History", "Physics"]);
  const calculator = ustCalculator;
  const highLanguage = { ...core("3", "3", "3"), Physics: "3", [ustLanguage]: "N1" };
  for (const [code, base, withBonus] of [["JS5212", 21, 27.83], ["JS5300", 18, 23.98], ["JS5812", 26.5, 27.55]]) {
    fixture(code, calculator, highLanguage, false, base);
    fixture(code, calculator, { ...highLanguage, History: "3" }, code === "JS5212", withBonus);
  }
  for (const code of ["JS5312", "JS5331", "JS5332", "JS5822"]) {
    fixture(code, calculator, highLanguage, false, 19.5);
    fixture(code, calculator, { ...highLanguage, History: "3" }, false, 25.69);
    fixture(code, calculator, { ...core("5", "4", "3"), Music: "5", History: "4", Physics: "2" }, true, 29.5);
  }
  // Both routes require Chemistry. Preserve the legacy substitution for
  // a Combined Science subject only when it includes Chemistry. ICT
  // exercises the Maths 2 branch, while History isolates the Maths 3 route.
  for (const [level, second] of [["2", "Information and Communication Technology"], ["3", "History"]]) {
    const profile = { ...core("3", "3", level), [second]: "3" };
    for (const subject of ["Combined Science: Biology + Chemistry", "Combined Science: Physics + Chemistry"]) {
      thresholds("JS1202", city, { ...profile, [subject]: "3" }, [subject]);
    }
    fixture("JS1202", city, { ...profile, "Combined Science: Biology + Physics": "3" }, false);
  }

  // HKU's published comparison uses Weighting 9. M1 and M2 each get
  // 2×. Category C is absent from the score even if it meets an elective.
  const weighting = "Reference(2026)/HKU/af_2025_HKU.pdf#page=5";
  const innovation = { ...core("4", "4", "4"), Biology: "4", Economics: "4" };
  const japanese = registry.category_c.find(name => name.startsWith("Japanese:"));
  for (const module of [m1, m2]) {
    fixture("JS6602", weighting, { ...innovation, [module]: "5**" }, true, 53);
  }
  fixture("JS6602", weighting, { ...innovation, [japanese]: "N1" }, true, 36);
  fixture("JS6602", weighting, { ...core("4", "4", "4"), Biology: "4", [japanese]: "N1" }, true, 30);

  const entry = core("3", "3", "4");
  const hkbu = "Reference(2026)/HKBU/2026-GER-PERs.pdf#page=1";
  const apl = { "Computer Game and Animation Design": "Attained with Distinction (I)" };
  for (const module of [m1, m2]) {
    for (const [code, source] of [["JS4408", cuhk], ["JS6004", hku], ["JS2020", hkbu]]) {
      fixture(code, source, { ...entry, Biology: "3", [japanese]: "N1" }, true);
      fixture(code, source, { ...entry, History: "3", [module]: "3" }, true);
      fixture(code, source, { ...entry, [module]: "5", [japanese]: "N1" }, false);
    }
    fixture("JS2020", hkbu, { ...entry, [module]: "5", ...apl }, false);
    for (const level of ["3", "4"]) {
      const lowerMaths = { ...entry, [math]: level, [module]: "5" };
      fixture("JS4238", cuhk + "#page=3", { ...lowerMaths, [japanese]: "N1" }, false);
      fixture("JS4238", cuhk + "#page=3", { ...lowerMaths, History: "3" }, true);
      fixture("JS4238", cuhk + "#page=3", { ...lowerMaths, [module]: "4", History: "3" }, false);
    }
    fixture("JS6729", hku, { ...entry, [module]: "4", History: "3" }, true);
    fixture("JS6729", hku, { ...entry, [module]: "4", [japanese]: "N1" }, false);
  }
  fixture("JS2020", hkbu, { ...entry, History: "3", ...apl }, true);
  for (const strand of ["Food Science and Technology", "Fashion, Clothing and Textiles"]) {
    const subject = "Technology and Living (" + strand + ")";
    thresholds("JS6602", listings, { ...entry, [subject]: "4", History: "3" }, [subject, "History"]);
  }
  const diploma = "Reference(2026)/EdUHK/EdUHK_Entrance_Requirements_and_Admission_Score_Calculation.pdf#page=2";
  const languages = { [chi]: "2", [eng]: "2" };
  for (const maths of [true, false]) {
    for (const attained of [true, false]) {
      const other = { ...(maths ? { [math]: "2" } : { Biology: "2" }),
        ...(attained ? { [csd]: "A" } : { Physics: "2" }), History: "2" };
      const grades = { ...languages, ...other };
      thresholds("JS8507", diploma, grades, Object.keys(grades));
    }
  }
}

if (cycle === "2027") {
  // JUPAS requirements were checked against the archived 2027 programme
  // details. These literals intentionally do not consult the generated rules.
  const jupas = "https://www.jupas.edu.hk/en/programme/";
  const biology = { ...core("3", "3", "2"), Biology: "3", History: "3" };
  const japanese = registry.category_c.find(name => name.startsWith("Japanese:"));
  const dist = "Attained with Distinction (I)";
  const robot = cuhk + "#page=7";
  thresholds("JS4472", robot, { ...biology, [math]: "4" }, [math, "Biology", "History"]);
  thresholds("JS4472", robot, { ...core("3", "3", "4"), [m2]: "3", History: "3" }, [math, m2, "History"]);
  fixture("JS4472", robot, { ...core("3", "3", "4"), Economics: "3", History: "3" }, false);
  fixture("JS4472", robot, { ...core("3", "3", "4"), [m1]: "4", [japanese]: "N1" }, false);
  fixture("JS4472", robot, { ...core("3", "3", "4"), Biology: "3", [japanese]: "N1" }, true);

  // HKU's normal JS6133 requirement is English 4. JUPAS describes individual
  // consideration for a 3. The two HKUMed programmes have different rules.
  thresholds("JS6133", hku + "#page=2", { ...biology, [eng]: "4" }, [eng, math]);
  const medicine = "Reference(2027)/HKU/medicine_retake.json";
  const medical = { ...core("4", "4", "4"), Biology: "4", Chemistry: "4", Physics: "4" };
  fixture("JS6456", medicine, medical, true, 23.6, ["Chemistry"]);
  fixture("JS6626", medicine, medical, true, 24);
  fixture("JS6626", medicine, medical, false, 24, ["Chemistry"]);

  thresholds("JS3240", jupas + "polyu/JS3240", biology, [math, "Biology", "History"]);
  const polyu = { ...core("3", "3", "2"), Biology: "3" };
  fixture("JS3240", jupas + "polyu/JS3240", { ...polyu, "Accounting in Practice": dist }, true);
  fixture("JS3240", jupas + "polyu/JS3240", { ...polyu, "Accounting in Practice": "Attained" }, false);

  thresholds("JS2010", jupas + "hkbu/JS2010", biology, [math, "Biology", "History"]);
  fixture("JS2010", jupas + "hkbu/JS2010", { ...polyu, [m1]: "3" }, true);
  fixture("JS2010", jupas + "hkbu/JS2010", { ...core("3", "3", "2"), [m1]: "3", [japanese]: "N1" }, false);

  thresholds("JS5300", jupas + "hkust/JS5300", { ...core("3", "4", "3"), History: "3", [m1]: "3" },
    [eng, math, "History", m1]);
  fixture("JS5300", jupas + "hkust/JS5300", { ...core("3", "4", "3"), [m1]: "5", [m2]: "5" }, false);

  thresholds("JS7225", jupas + "lingnanu/JS7225", { ...core("3", "3", "3"), History: "2", Physics: "2" },
    [math, "History", "Physics"]);
  thresholds("JS9009", jupas + "hkmu/JS9009", { ...core("3", "3", "2"), History: "2", Physics: "2" },
    [math, "History", "Physics"]);
  fixture("JS9009", jupas + "hkmu/JS9009", { ...core("3", "3", "2"), History: "2", "AI and Robotics": "Attained" }, true);
  thresholds("JSSH02", jupas + "sssdp/JSSH02", { ...core("3", "3", "3"), History: "2" }, [math, "History"]);
  thresholds("JSSA01", jupas + "sssdp/JSSA01", { ...core("3", "3", "2"), Biology: "2" }, [math, "Biology"]);
  fixture("JSSA01", jupas + "sssdp/JSSA01", { ...core("3", "3", "2"), [m2]: "5**" }, false);

  thresholds("JS8008", jupas + "eduhk/JS8008", { ...core("3", "3", "3"), Biology: "3", Economics: "2" },
    [math, "Biology", "Economics"]);
  fixture("JS8008", jupas + "eduhk/JS8008", { ...core("3", "3", "3"), Geography: "4", Economics: "4" }, false);

  // JS8507 requires Chinese, English and three other results. CSD may
  // occupy a slot but contributes no points. At most two ApL subjects count.
  const diploma = jupas + "eduhk/JS8507";
  const languages = { [chi]: "2", [eng]: "2" };
  fixture("JS8507", diploma, { ...languages, [math]: "2", [csd]: "A", History: "2" }, true, 10);
  fixture("JS8507", diploma, { ...languages, [math]: "2", Biology: "2", History: "2" }, true, 12);
  fixture("JS8507", diploma, { ...languages, [csd]: "A", Biology: "2", History: "2" }, true, 10);
  fixture("JS8507", diploma, { ...languages, Physics: "2", Biology: "2", History: "2" }, true, 12);
  fixture("JS8507", diploma, { ...languages, Biology: "2", History: "2" }, false);
  const twoApL = { ...languages, "AI and Robotics": dist, Cybersecurity: dist };
  fixture("JS8507", diploma, { ...twoApL, [csd]: "A" }, true);
  fixture("JS8507", diploma, { ...twoApL, "Accounting in Practice": dist }, false);
}

for (const report of Object.values(programmes)) {
  if (report.sourceReview) summary.sourceReviews++;
  if (report.status !== "failed") {
    if (report.unresolved.length) report.status = "unresolved";
    else if (report.independent.length) report.status = "independentlyChecked";
  }
  summary[report.status]++;
}

const dir = new URL(verificationDir + "/", root);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("boundaries.json", dir), JSON.stringify({
  cycle, fingerprint, version: readFileSync(new URL(runtime.version, root), "utf8").trim(), summary,
  scope: {
    observed: "Each encoded route at its minima and one grade below each. One isolated elective assignment per route.",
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
