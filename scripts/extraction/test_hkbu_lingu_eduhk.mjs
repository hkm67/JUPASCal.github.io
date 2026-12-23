// Check production scoring and eligibility against archived public calculator
// cases. The synthetic electives include combinations that force a choice
// between subjects after weighting and an independent entry check.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const rows = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8"))
  : read("data/processed/JUPAS_2027_Unified_Data.json");
const programmes = Object.fromEntries(rows.map(p => [p.jupas_code, p]));
const registry = read("data/raw/subjects.canonical.json");
const [chi, eng, math, csd] = registry.core;
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/calculator.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm",
  define: { __ADMISSION_CYCLE__: JSON.stringify("2027") },
});
const { calculateScore, checkEligibility } = await import("data:text/javascript;base64," +
  Buffer.from(outputFiles[0].contents).toString("base64"));

function entry(code, grades, expected, label = "") {
  const programme = programmes[code];
  const { eligible } = checkEligibility(grades, programme.min_requirements_2027, programme);
  assert.equal(eligible, expected !== null, `${code} ${label} entry`);
  if (expected !== null) {
    assert.equal(calculateScore(grades, programme, "2027").totalScore, expected, `${code} ${label} total`);
  }
}

const subjects = {
  A010: chi, A020: eng, A030: math, A045: csd,
  A031: registry.math_extended.module_1, A032: registry.math_extended.module_2,
  A050: "Chinese Literature", A060: "Literature in English", A070: "Chinese History",
  A090: "Ethics and Religious Studies", A100: "Geography", A110: "History",
  A130: "Biology", A140: "Chemistry", A180: "Design and Applied Technology",
  A190: "Health Management and Social Care", A200: "Information and Communication Technology",
  A210: "Technology and Living (Food Science and Technology)",
  A211: "Technology and Living (Fashion, Clothing and Textiles)", A220: "Music", A230: "Visual Arts",
};
function academic(items) {
  return Object.fromEntries(items.map(item => {
    const [key, grade] = item.split(":");
    assert.ok(subjects[key], key);
    return [subjects[key], key === "A045" ? "A" : grade];
  }));
}
const { calculator_2027: hkbu } = read("Reference(2027)/HKBU/score_references.json");
for (const item of hkbu) entry(item.code, academic(item.subjects), item.total);
const apl = read("Reference(2027)/HKBU/apl_calculator.json");
const dist = "Attained with Distinction (II)";
const normalize = s => s.replaceAll("–", "-").toLowerCase();
const titles = new Map(registry.category_b.map(n => [normalize(n), n]));
const aliases = { B650: "TV Infotainment Production", B714: "eSports Technology and Management" };
function course(code) {
  const subject = aliases[code] ?? titles.get(normalize(apl.courses[code]));
  assert.ok(subject, code);
  return subject;
}
assert.equal(apl.apl_points, 4);
let secondElectives = 0, disputedElectives = 0;
for (const [programme, items] of Object.entries(apl.results)) {
  for (const [code, expected] of Object.entries(items)) {
    const disputed = programme === "JS2620" && ["B592", "B618", "B660", "B713", "B714", "B722"].includes(code);
    if (disputed) {
      assert.equal(expected, null, "Review JS2620 calculator and JUPAS disagreement");
      disputedElectives++;
    }
    entry(programme, { ...academic(apl.fixed), [course(code)]: dist }, disputed ? 20 : expected?.total ?? null, code);
    secondElectives++;
  }
}
assert.equal(secondElectives, 150);
assert.equal(disputedElectives, 6);
const pairs = read("Reference(2027)/HKBU/elective_pairs.json");
const pairCore = academic(pairs.fixed);
let checkedPairs = 0;
for (const [code, samples] of Object.entries(pairs.pairs)) {
  for (const [pair, [a, b, expected]] of Object.entries(samples)) {
    const [first, second] = pair.split("+").map(course);
    const grades = { ...pairCore, [first]: dist, [second]: dist };
    entry(code, grades, expected, pair);
    const selected = calculateScore(grades, programmes[code], "2027").selected;
    for (const [subject, points] of [[first, a], [second, b]]) {
      assert.equal(selected.find(s => s.subject === subject)?.weightedScore, points, code + " " + subject);
    }
    checkedPairs++;
  }
}
assert.equal(checkedPairs, 780);
const highLanguages = {
  C0100J: [registry.category_c[2], "N1"], C0300F: [registry.category_c[0], "C2"],
  C0400S: [registry.category_c[4], "C2"],
};
let controls = 0;
for (const [code, checks] of Object.entries(pairs.controls)) {
  for (const [key, expected] of Object.entries(checks)) {
    const base = pairs.fixed_override[code] ? academic([...pairs.fixed.slice(0, -1), pairs.fixed_override[code]]) : pairCore;
    const grades = { ...base };
    for (const input of key.split(" ")) {
      const [name, grade] = input.split(":");
      if (name.startsWith("B")) grades[course(name)] = grade === "4" ? dist : "Attained";
      else if (name.startsWith("C")) {
        const [subject, level] = highLanguages[name];
        grades[subject] = level;
      } else Object.assign(grades, academic([input]));
    }
    entry(code, grades, expected, key);
    controls++;
  }
}
assert.equal(controls, 47);

const lingnan = read("Reference(2027)/LingU/calculator_2026.json");
assert.deepEqual(lingnan.fixed_subjects, { D010: "5", D020: "5", D030: "5", D150: "5" });
const byCode = { D688: "Pâtisserie and Café Operations", D726: "Practical Translation (CHI-ENG)" };
const lingu = rows.filter(p => p.institution === "LingnanU");
assert.equal(lingu.length, 23);
let accepted = 0, excluded = 0;
for (const [key, { name, scores }] of Object.entries(lingnan.samples)) {
  const subject = byCode[key] ?? name;
  const grades = { [chi]: "5", [eng]: "5", [math]: "5", [csd]: "A", Physics: "5", [subject]: dist };
  for (const p of lingu) {
    const result = calculateScore(grades, p, "2026");
    const expected = scores[p.jupas_code];
    assert.equal(result.selected.some(item => item.subject === subject), expected != null, `${p.jupas_code} ${key}`);
    if (expected != null) {
      assert.equal(result.totalScore, expected, `${p.jupas_code} ${key} historical total`);
      accepted++;
    } else excluded++;
  }
}

const lingCases = read("Reference(2027)/LingU/electives_2026.json").cases;
const lingSubjects = {
  D010: chi, D020: eng, D030: math, D150: "Physics", D720: "AI in Business",
  D688: "Pâtisserie and Café Operations", D701: "Display and Jewellery Design",
  DC88: registry.category_c[2], DC90: registry.category_c[0], DC91: registry.category_c[4], DC92: registry.category_c[1],
};
const lingLevels = { D2: dist, DI: "Attained with Distinction (I)", TT: "Attained", N1P: "N1", C2P: "C2" };
let lingChecks = 0;
for (const { grades, scores } of lingCases) {
  const profile = { [csd]: "A" };
  for (const [key, grade] of Object.entries(grades)) {
    assert.ok(lingSubjects[key], key);
    profile[lingSubjects[key]] = lingLevels[grade] ?? grade;
  }
  for (const [code, expected] of Object.entries(scores)) {
    assert.equal(calculateScore(profile, programmes[code], "2026").totalScore, expected, code + " " + JSON.stringify(grades));
    lingChecks++;
  }
  if (!Object.keys(scores).length) entry("JS7214", profile, null, "Two ApL results alone");
}

const education = read("Reference(2027)/EdUHK/calculator_2027.json");
let excludedCsd = 0;
for (const { code, grades, total } of education.cases) {
  if (code === "JS8507" && total !== null && grades[csd] === "A" && Object.keys(grades).length === 5) {
    // The entrance table explicitly excludes CSD. For a four-subject total
    // the public calculator includes an unexplained point. Re-evaluate this
    // exception if the official display or written rule changes.
    const expected = 1.5 * (Number(grades[chi]) + Number(grades[eng])) +
      Number(grades[math]) + Number(grades.History ?? grades.Biology);
    assert.equal(total, expected + 1, "Review EdUHK's four-subject calculator");
    entry(code, grades, expected, "CSD earns no points");
    excludedCsd++;
  } else entry(code, grades, total, JSON.stringify(grades));
}
assert.equal(excludedCsd, 3);
// Independent EdUHK examples. The higher diploma accepts CSD in the count
// but assigns it no points, and permits up to two ApL electives.
const hd = { [chi]: "2", [eng]: "2" };
entry("JS8507", { ...hd, [math]: "2", [csd]: "A", Biology: "2" }, 10);
entry("JS8507", { ...hd, [math]: "2", Biology: "2", Chemistry: "2" }, 12);
entry("JS8507", { ...hd, [csd]: "A", Biology: "2", Chemistry: "2" }, 10);
entry("JS8507", { ...hd, Biology: "2", "Child Care and Development": dist, "Child Care and Education": dist }, 20);
entry("JS8507", { ...hd, "AI in Business": dist, "Child Care and Development": dist, "Child Care and Education": dist }, null);
// Historical Liberal Studies and CSD fill one position together. Only
// Liberal Studies can earn points, including after a later CSD sitting.
const ls = registry.legacy_core;
entry("JS8507", { ...hd, [ls]: "2", [math]: "2", Biology: "2" }, 12);
entry("JS8507", { ...hd, [ls]: "5**", [csd]: "A", Biology: "2" }, null);
entry("JS8507", { ...hd, [ls]: "5**", [csd]: "A", Biology: "2", [math]: "2" }, 17);
entry("JS8507", { ...hd, [ls]: "1", [math]: "2", Biology: "2" }, null);
const core = { [chi]: "4", [eng]: "4", [math]: "4", [csd]: "A" };
entry("JS8007", { ...core, Economics: "4", "AI in Business": dist }, 22);
entry("JS8013", { ...core, History: "4", "Child Care and Development": dist }, 22);
entry("JS8012", { ...core, Geography: "4", Physics: "4" }, 25);
entry("JS8702", { ...core, Physics: "4", Biology: "4" }, 26.4);
for (const subject of ["Integrated Science", "Combined Science: Biology + Chemistry"]) {
  const profile = { ...core, [subject]: "4", History: "4", [ls]: "5**" };
  entry("JS8702", profile, 24.6);
  entry("JS8714", profile, 27);
}

// Check the four higher diploma routes against the simpler written rule,
// including partial profiles and mixed sittings. At most four electives are
// present at once. Only one of the two core civic subjects can qualify.
const options = [
  ["History", "2", 2],
  ["Child Care and Development", dist, 6],
  ["AI in Business", "Attained with Distinction (I)", 3],
  [registry.category_c[2], "N2", 5],
];
let diplomaProfiles = 0;
for (const civic of [undefined, "U", "A"]) {
  for (const prior of [undefined, "1", "2", "5**"]) {
    for (const maths of [undefined, "1", "2"]) {
      for (let mask = 0; mask < 1 << options.length; mask++) {
        const grades = { ...hd };
        if (civic) grades[csd] = civic;
        if (prior) grades[ls] = prior;
        if (maths) grades[math] = maths;
        const chosen = options.filter((_, i) => mask & (1 << i));
        for (const [subject, grade] of chosen) grades[subject] = grade;
        const others = chosen.length + Number(maths === "2") + Number(civic === "A" || prior === "2" || prior === "5**");
        const points = [3, 3, Number(maths ?? 0), prior === "5**" ? 7 : Number(prior ?? 0), ...chosen.map(x => x[2])];
        const expected = points.sort((a, b) => b - a).slice(0, 5).reduce((sum, value) => sum + value, 0);
        entry("JS8507", grades, others >= 3 ? expected : null, JSON.stringify(grades));
        diplomaProfiles++;
      }
    }
  }
}
// An explicit 2027 business-area premium replaces the 2026 calculator's ×1.
entry("JS7214", { ...core, Physics: "4", "AI in Business": dist }, 29.2);
entry("JS7214", { ...core, Physics: "3", "AI in Business": dist, "Pâtisserie and Café Operations": dist }, 29.2);
entry("JS7214", { ...core, [registry.category_c[2]]: "N1", [registry.category_c[0]]: "C2" }, 34);
entry("JS2110", { ...core, "AI in Business": dist, [registry.category_c[2]]: "N1" }, null);
const japanese = registry.category_c[2];
const urdu = registry.category_c[5];
const language = { ...core, Biology: "4", [japanese]: "N2" };
entry("JS2110", language, 23.5);
assert.equal(calculateScore(language, programmes.JS2110, "2026").totalScore, 18);
entry("JS2110", { ...core, Biology: "4", [urdu]: "C" }, null);
entry("JS7101", { ...core, Biology: "4", [urdu]: "B" }, 24);
const lowerUrdu = { ...core, Biology: "4", [urdu]: "C" };
entry("JS7101", lowerUrdu, null);
assert.equal(calculateScore(lowerUrdu, programmes.JS7101, "2026").totalScore, 23);
entry("JS5411", { ...core, [registry.math_extended.module_1]: "4", [japanese]: "N2" }, 27.5);
entry("JS5712", language, 29.5);
entry("JS5712", { ...language, [registry.category_c[0]]: "B1" }, 29.5);
entry("JS5712", { ...core, [japanese]: "N2", [registry.category_c[0]]: "B1" }, null);
entry("JS5412", language, null);
entry("JS5300", { ...core, Biology: "4", "AI in Business": dist }, null);
console.log(`HKBU matched ${hkbu.length} academic, ${secondElectives - disputedElectives} ApL, ${checkedPairs} pairs and ${controls} controls. ` +
  `Applied ${disputedElectives} JS2620 published eligibility exceptions. ` +
  `Lingnan passed ${accepted + lingChecks} historical totals, ${excluded} exclusions and the JS7214 entry premium. ` +
  `EdUHK matched ${education.cases.length - excludedCsd} calculator cases with ${excludedCsd} documented CSD discrepancies. ` +
  `17 hand-calculated cases, ${diplomaProfiles} diploma combinations and cross-cycle elective checks passed.`);
