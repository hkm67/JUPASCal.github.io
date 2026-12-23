// Run offline with npm run audit:jupas:2026 or npm run audit:jupas:2027.
// Two sweeps of checkEligibility, before any score-based gates.
// First, Chinese, English and compulsory Maths stay at 5, CSD at Attained.
// Enumerate all 229 compatible pairs from 20 current Category A electives
// plus M1 and M2 at all 64 ordered grade combinations. Pair each of the
// 22 subjects at all eight grades with Japanese N1. Also try empty and
// single-elective controls.
// Then vary all three core grades and CSD with a qualifying elective set,
// including alternatives at CityUHK, CUHK and EdUHK. This is not a full
// cross product. Neither sweep covers ApL, legacy exams, retakes or NCS.
//
// Expected decisions come only from archived JUPAS requirements and the
// limited institutional interpretations documented below. The subject
// registry supplies spelling. The generated rules and the app are read
// separately and used only for the actual result.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { scoringFingerprint } from "./utils/scoring_inputs.mjs";

const root = new URL("../", import.meta.url);
const sourceFile = cycle === "2026" ? "data/raw/jupas_programme_details_2026.json"
  : "Reference(2027)/JUPAS/details_2027.json";
export const jupasFingerprint = () =>
  scoringFingerprint(cycle, ["scripts/audit_jupas_requirements.mjs", sourceFile]);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const registry = read("data/raw/subjects.canonical.json");
const [chi, eng, math, csd] = registry.core;
const labels = ["U", "1", "2", "3", "4", "5", "5*", "5**"];
const { module_1: m1, module_2: m2 } = registry.math_extended;
const japanese = registry.category_c.find(s => s.startsWith("Japanese:"));
const academic = registry.category_a.filter(s => s !== "Integrated Science" && !s.startsWith("Combined Science:"));
const current = [...academic, m1, m2];
const names = new Map(academic.map(s => [s.toUpperCase(), s]));
const moduleSubject = s => s === m1 || s === m2;
const clean = text => text.replace(/\s+/gu, " ").trim();
const table = "Elective Subject(s) Minimum Level";
const one = "One of the following elective subjects:";
const two = "Two of the following elective subjects:";
const extended = "MATHEMATICS EXTENDED MODULE 1 OR 2";
const conditional = "ANY 1 SUBJECT for students who have attained Level 3 or above in MATHEMATICS COMPULSORY PART";

assert.equal(names.size, 20);
assert.equal(new Set([...current, japanese]).size, 23);
assert.ok(japanese && m1 && m2);

// JUPAS flattened the row labels and levels into programme_electives. Only
// raw_text preserves the choice headings and Or separators. Align the two
// in order. An unknown separator, unmatched row or extra row must fail.
function readRoutes(code, raw, rows) {
  const start = raw.indexOf(table);
  assert.ok(start >= 0 && rows.length, code + " missing elective table");
  let rest = raw.slice(start + table.length).trim();
  const routes = [[]];
  let group;
  for (const row of rows) {
    const label = clean(row.subject) + " " + clean(row.min_level);
    const index = rest.indexOf(label);
    assert.ok(index >= 0, code + " missing source row " + label);
    const heading = rest.slice(0, index).trim();
    rest = rest.slice(index + label.length).trim();
    assert.ok(["", one, two, "Or"].includes(heading), code + " unknown heading " + heading);
    if (heading === "Or") {
      assert.ok(routes.at(-1).length, code + " empty alternative");
      routes.push([]);
      group = undefined;
    }
    if (heading === one || heading === two) {
      group = { count: heading === two ? 2 : 1, rows: [] };
      routes.at(-1).push(group);
    }
    if (group) group.rows.push(row);
    else routes.at(-1).push({ count: 1, rows: [row] });
  }
  assert.match(rest, /^(?:Notes?\b|Remarks?\b|\^?Applicants\b|Core Subjects Minimum Level|Non-Academic\b|The calculation\b|The result\(s\)|Subject weightings?\b)/i,
    code + " unparsed end of table " + rest.slice(0, 80));
  return routes;
}

// Interpret the footnotes on "ANY". The evidence below applies only to
// the sampled profiles. In particular, N1 clears any tested language floor.
function wildcardPolicy(code, school, raw) {
  let language = true;
  let modules = true;
  const coreHeading = "Core Subjects Minimum Level";
  assert.ok(raw.includes(coreHeading), code + " missing core table");
  if (school === "CityUHK") {
    const exceptions = raw.match(/Unspecified electives may include Category A.*?\(except for (JS[^)]+)\) and Category C.*?\(except for (JS[^)]+)\)/);
    assert.ok(exceptions, code + " CityUHK general elective exceptions");
    const excluded = exceptions.slice(1).map(list => list.match(/JS\d{4}/g));
    assert.deepEqual(excluded.map(list => list.length), [1, 8], code + " review CityUHK exceptions");
    modules = !excluded[0].includes(code);
    language = !excluded[1].includes(code);
  } else if (school === "CUHK") {
    // CUHK Useful Information includes M1/M2 as a
    // Category A option even for JS4550, JS4601 and JS4648 (pp. 1, 11–12).
    // Medicine explicitly rules out a module as an elective (p. 10 note 4).
    language = !/any (?:one |1 )?Category A elective subject|any elective subject \(Category A\)/i.test(raw);
    modules = !["JS4501", "JS4502"].includes(code);
  } else if (school === "HKBU") {
    // The general table mentions Category C even for the courses that
    // restrict their second elective in programme-specific notes.
    language = raw.split(coreHeading)[0].includes("Category C");
  } else if (school === "HKUST") {
    language = /Score 3 or above in Category C/i.test(raw);
  } else if (school === "PolyU") {
    // Nursing restricts both electives. The general table still expressly
    // offers one elective plus M1/M2 as an alternative.
    language = !raw.includes("at least two HKDSE elective subjects from Category A");
  } else if (school === "SSSDP") {
    // Supplement the short tables with TWC and HSUHK entry policies.
    // https://www.twc.edu.hk/uploads/files/admission/2027-28_Prospectus.pdf
    // https://admission.hsu.edu.hk/undergraduate-admissions/year-1-entry/hkdse-sssdp/entrance-requirements/
    const onlyA = /The elective subject should be from Category A|Only applicants who have taken elective subjects under Category A/i.test(raw);
    language = !onlyA && !code.startsWith("JSST");
    modules = !onlyA && !code.startsWith("JSSH");
  } else {
    assert.ok(["EdUHK", "HKMU", "HKU", "LingnanU"].includes(school), code + " unknown institution");
  }
  return { language, modules };
}

// Produce one predicate per source option. An option tests just one result.
function option(code, row, policy) {
  const label = clean(row.subject).replace(/ (?:NOTES?[1-3]?|\([12]\)|\*)$/i, "");
  if (label === "HEALTH CARE PRACTICE 1") {
    assert.equal(code, "JSST03");
    assert.equal(row.min_level, "Attained with Distinction (I)");
    return { accepts: () => false }; // ApL is outside this sample.
  }
  assert.match(row.min_level, /^[2345]$/, code + " unknown level");
  const floor = Number(row.min_level);
  if (label === conditional) assert.equal(code, "JS1202"); // fixed Maths 5
  if (label.startsWith("ANY ")) {
    const wildcard = label === conditional ? "ANY 1 SUBJECT" : label;
    const match = wildcard.match(/^ANY (?:([23]) SUBJECTS|1 SUBJECT(?: \(EXCLUDING APPLIED LEARNING\) [124]| \(EXCLUDING APPLIED LEARNING, OTHER LANGUAGE\))?)$/);
    assert.ok(match, code + " unknown wildcard " + label);
    const count = Number(match[1] || 1);
    const n1 = policy.language && !label.includes("OTHER LANGUAGE");
    return { count, accepts: ([subject, level]) => subject === japanese ? n1 :
      level >= floor && (policy.modules || !moduleSubject(subject)) };
  }

  const subjects = new Set();
  // Lower-case "or" joins subject labels. Upper-case OR belongs to M1/M2.
  for (const token of label.split(" or ")) {
    if (token === extended) {
      subjects.add(m1).add(m2);
    } else if (token === "COMBINED SCIENCE") {
      assert.equal(code, "JS6365"); // Previous sittings only.
    } else {
      // Both BAFS streams share one input in the canonical registry.
      const key = token.replace(/ \((ACCOUNTING|BUSINESS MANAGEMENT)\)$/, "");
      assert.ok(names.has(key), code + " unknown elective " + token);
      subjects.add(names.get(key));
    }
  }
  // Both HKUST admission requirements PDFs explicitly
  // includes DAT for JS5711. JUPAS lists the other four options only.
  if (code === "JS5711" && label !== extended) {
    assert.equal(label, "BIOLOGY or CHEMISTRY or PHYSICS or INFORMATION AND COMMUNICATION TECHNOLOGY");
    subjects.add("Design and Applied Technology");
  }
  assert.ok(subjects.size, code + " empty named pool");
  return { accepts: ([subject, level]) => subjects.has(subject) && level >= floor };
}

function slots(code, { count, rows }, policy) {
  const options = rows.map(row => option(code, row, policy));
  const any = options.filter(o => o.count);
  assert.ok(any.length <= 1, code + " multiple wildcards in one group");
  if (options.length === 1 && any.length) {
    // Lingnan says both "Two of" and "ANY 2 SUBJECTS" for the same two.
    assert.ok(count === 1 || count === any[0].count, code + " ambiguous number of subjects");
    if (any[0].count === 3) {
      // EdUHK JS8507 counts Maths and CSD towards the three other subjects
      // (2026 entrance table p.2 and 2027 calculator). Both pass here.
      assert.equal(code, "JS8507");
      assert.equal(rows[0].min_level, "2");
      return [any[0].accepts];
    }
    return Array(any[0].count).fill(any[0].accepts);
  }
  if (any.length) assert.equal(any[0].count, 1, code);
  const choice = result => options.some(o => o.accepts(result));
  if (count === 1) return [choice];
  if (!any.length) return [choice, choice];
  // "Two of" with named subjects plus one ANY row requires a named
  // elective and one unrestricted elective. The wildcard can be used once.
  const named = options.filter(o => !o.count);
  return [result => named.some(o => o.accepts(result)), any[0].accepts];
}

export function sourceRule(detail) {
  const { jupas_code: code, institution: school, requirements: req } = detail;
  const raw = clean(req.raw_text);
  const policy = wildcardPolicy(code, school, raw);
  const routes = readRoutes(code, raw, req.programme_electives)
    .map(route => route.flatMap(group => slots(code, group, policy)));
  if (code === "JS6365") {
    // The HKU programme table specifies a science. The general table
    // supplies the second elective at 3, including M1/M2 or a language.
    assert.equal(routes.length, 1);
    assert.equal(routes[0].length, 1);
    const general = readRoutes(code, raw.slice(raw.lastIndexOf(table)), req.general_electives);
    assert.deepEqual(general.map(route => route.length), [2, 2]);
    const [academic, any, repeated, module] = req.general_electives;
    assert.equal(academic.subject, "ANY 1 SUBJECT (EXCLUDING APPLIED LEARNING, OTHER LANGUAGE)");
    assert.deepEqual(repeated, academic);
    assert.equal(any.subject, "ANY 1 SUBJECT (EXCLUDING APPLIED LEARNING) 4");
    assert.equal(module.subject, extended);
    assert.ok(req.general_electives.every(row => row.min_level === "3"), code);
    routes[0].push(option(code, any, policy).accepts);
  }
  const single = code === "JS8507" || (school === "SSSDP" && !code.startsWith("JSSU"));
  for (const route of routes) assert.equal(route.length, single ? 1 : 2, code + " unexpected elective count");

  // HKBU, CUHK and HKU require at least one ordinary Category A elective.
  // The only pair lacking one in this matrix is M1 or M2 plus Japanese.
  const needsAcademic = ["HKBU", "CUHK", "HKU"].includes(school);
  return results => {
    if (needsAcademic && !results.some(([subject]) => subject !== japanese && !moduleSubject(subject))) return false;
    // At most two electives. Try each order explicitly, never reusing one
    // subject to satisfy two slots. No app matching helper is involved.
    const [a, b] = results;
    return routes.some(([first, second]) => second
      ? !!b && ((first(a) && second(b)) || (first(b) && second(a)))
      : results.some(first));
  };
}

export function profiles() {
  const cases = [];
  // The source tables use integer minima from 2 to 5. Ranks above 5
  // express order, not score points or institutional conversions.
  const levels = [...labels.keys()];
  const technology = name => name.startsWith("Technology and Living (");
  const add = (...results) => {
    const grades = { [chi]: "5", [eng]: "5", [math]: "5", [csd]: "A" };
    for (const [subject, level] of results) grades[subject] = subject === japanese ? level : labels[level];
    cases.push({ results, grades });
  };
  for (const [i, a] of current.entries()) {
    for (const b of current.slice(i + 1)) {
      if ((moduleSubject(a) && moduleSubject(b)) || (technology(a) && technology(b))) continue;
      for (const x of levels) for (const y of levels) add([a, x], [b, y]);
    }
    for (const x of levels) add([a, x], [japanese, "N1"]);
  }
  assert.equal(cases.length, 229 * 8 * 8 + 22 * 8);
  // Empty and single-subject controls distinguish one vs two electives and
  // expose over-acceptance hidden by an otherwise qualifying second result.
  add();
  add([japanese, "N1"]);
  for (const subject of current) for (const level of levels) add([subject, level]);
  assert.equal(new Set(cases.map(c => JSON.stringify(c.grades))).size, 15010);
  return cases;
}

// The programme core table precedes the general one. Keep the order and
// notes intact when matching raw text, then remove only recognised notes.
export function coreVariants(detail, qualifying) {
  const { jupas_code: code, requirements: req } = detail;
  const raw = clean(req.raw_text);
  const text = req.programme_core.map(r => clean(r.subject + " " + r.min_level)).join(" ");
  const start = raw.indexOf("Core Subjects Minimum Level ");
  assert.ok(start >= 0 && raw.startsWith("Core Subjects Minimum Level " + text + " " + table, start),
    code + " misaligned core table");
  const subjects = new Map([["CHINESE LANGUAGE", chi], ["ENGLISH LANGUAGE", eng],
    ["MATHEMATICS COMPULSORY PART", math], ["CITIZENSHIP AND SOCIAL DEVELOPMENT", csd]]);
  const minima = {};
  for (const { subject, min_level: level } of req.programme_core) {
    const name = subjects.get(clean(subject).replace(/ (?:Note[123]|[13]|\^)$/i, ""));
    assert.ok(name && !Object.hasOwn(minima, name), code + " invalid core subject " + subject);
    if (name === csd) assert.equal(level, "Attained", code);
    else assert.match(level, /^[2345]$/, code + " unknown core minimum");
    minima[name] = name === csd ? "A" : Number(level);
  }
  assert.deepEqual(Object.keys(minima).sort(), (code === "JS8507" ? [chi, eng] : registry.core.slice()).sort(), code);
  const variant = (electives, maths = minima[math]) => ({
    electives, chinese: minima[chi], english: minima[eng], maths,
  });
  if (code === "JS8507") {
    // Both EdUHK publications allow Maths and attained CSD to contribute
    // to "ANY 3 SUBJECTS" alongside Chinese and English.
    assert.match(raw, /ANY 3 SUBJECTS Note 2/);
    return [variant({ History: "2" }), variant({ History: "2", Biology: "2" }),
      variant({ History: "2", Biology: "2", Physics: "2" })];
  }
  if (code === "JS1202") {
    assert.equal(minima[math], 2);
    assert.ok(raw.includes(conditional));
    return [variant({ Chemistry: "3", Biology: "3" }), variant({ Chemistry: "3", History: "3" }, 3)];
  }
  if (code === "JS4238") {
    assert.equal(minima[math], 5);
    assert.match(raw, /Module I or II at Level 5 is required if Mathematics \(Compulsory Part\) at Level 3 or 4/);
    return [variant({ Biology: "3", History: "3" }), ...[m1, m2].flatMap(subject => [
      variant({ History: "3", [subject]: "4" }), variant({ History: "3", [subject]: "5" }, 3),
    ])];
  }
  if (code === "JS6133") {
    // HKU Admissions Information 2027 p.2 gives English 4 as the standard
    // minimum. JUPAS describes individual consideration for a 3.
    assert.equal(minima[eng], 3);
    assert.match(raw, /level 3 in HKDSE English Language.*?case-by-case/i);
    minima[eng] = 4;
  }
  assert.ok(qualifying, code + " missing independent academic example");
  return [variant(qualifying)];
}

const coreProfiles = [];
for (let c = -1; c < labels.length; c++) for (let e = -1; e < labels.length; e++) {
  for (let m = -1; m < labels.length; m++) for (const a of [undefined, "U", "A"]) {
    const grades = {};
    if (c >= 0) grades[chi] = labels[c];
    if (e >= 0) grades[eng] = labels[e];
    if (m >= 0) grades[math] = labels[m];
    if (a) grades[csd] = a;
    coreProfiles.push({ grades, c, e, m, a });
  }
}
assert.equal(coreProfiles.length, 9 ** 3 * 3);

function auditCores(detail, qualifying, decide) {
  const variants = coreVariants(detail, qualifying);
  let eligible = 0, ineligible = 0;
  for (const { electives, chinese, english, maths } of variants) {
    const others = Object.keys(electives).length;
    for (const { grades, c, e, m, a } of coreProfiles) {
      const expected = c >= chinese && e >= english && (maths === undefined
        ? others + Number(m >= 2) + Number(a === "A") >= 3
        : m >= maths && a === "A");
      const input = { ...grades, ...electives };
      const result = decide(input);
      if (result !== expected) throw new Error(JSON.stringify({ code: detail.jupas_code, input, expected, result }));
      if (expected) eligible++;
      else ineligible++;
    }
  }
  assert.ok(eligible && ineligible);
  return { eligible, ineligible, variants };
}

async function audit() {
  const initialInputs = jupasFingerprint();
  const raw = read(sourceFile);
  const details = Array.isArray(raw) ? Object.fromEntries(raw.map(row => [row.jupas_code, row])) : raw;
  if (Array.isArray(raw)) assert.equal(raw.length, Object.keys(details).length, "Duplicate JUPAS listing");
  const expectedCounts = cycle === "2026"
    ? { CityUHK: 58, CUHK: 72, EdUHK: 26, HKBU: 22, HKMU: 28,
        HKU: 57, HKUST: 33, LingnanU: 23, PolyU: 46, SSSDP: 57 }
    : { CityUHK: 60, CUHK: 73, EdUHK: 26, HKBU: 22, HKMU: 28,
        HKU: 60, HKUST: 34, LingnanU: 23, PolyU: 47, SSSDP: 59 };
  const counts = {};
  const expected = new Map();
  for (const [code, detail] of Object.entries(details)) {
    assert.equal(code, detail.jupas_code);
    assert.equal(detail.url.replace(/\/$/, ""), "https://www.jupas.edu.hk/en/programme/" + detail.institution_key + "/" + code);
    counts[detail.institution] = (counts[detail.institution] || 0) + 1;
    expected.set(code, sourceRule(detail));
  }
  assert.deepEqual(counts, expectedCounts, "Review the source roster and coverage");
  const cases = profiles();

  const data = read(runtime.programmes);
  assert.deepEqual(data.map(p => p.jupas_code).sort(), [...expected.keys()].sort(), "Unmatched programme codes");
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL("src/lib/calculator.ts", root))],
    bundle: true, write: false, platform: "node", format: "esm",
    define: { __ADMISSION_CYCLE__: JSON.stringify(cycle) },
  });
  const { checkEligibility } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  let pairs = 0, controls = 0, mismatches = 0, coreChecks = 0;
  const programmes = {};
  for (const programme of data) {
    const code = programme.jupas_code;
    assert.equal(programme.institution, details[code].institution, code);
    const minimum = programme[`min_requirements_${cycle}`];
    assert.ok(minimum, code);
    const rule = expected.get(code);
    let failures = 0, passed = 0, qualifying;
    for (const { results, grades } of cases) {
      const wanted = rule(results);
      const actual = checkEligibility(grades, minimum, programme).eligible;
      if (results.length === 2) pairs++;
      else controls++;
      if (wanted) passed++;
      if (!qualifying && wanted && results.every(([, level]) => level === 5)) {
        qualifying = Object.fromEntries(results.map(([name]) => [name, "5"]));
      }
      if (actual !== wanted) {
        if (!failures) console.error(code, "first mismatch", { results, wanted, actual });
        failures++;
        mismatches++;
      }
    }
    assert.ok(passed > 0 && passed < cases.length, code + " missing positive or negative coverage");
    const core = auditCores(details[code], qualifying, input => checkEligibility(input, minimum, programme).eligible);
    coreChecks += core.eligible + core.ineligible;
    programmes[code] = { eligible: passed, ineligible: cases.length - passed, core };
    if (failures) console.error(code, failures, "mismatches", details[code].url);
  }
  assert.equal(coreChecks, (data.length + 7) * coreProfiles.length);
  console.log(cycle + " JUPAS eligibility", { programmes: data.length, pairs, controls, coreChecks,
    total: pairs + controls + coreChecks, mismatches });
  assert.equal(mismatches, 0, "JUPAS elective eligibility disagrees with the calculator");
  assert.equal(jupasFingerprint(), initialInputs, "Inputs changed during verification");
  const version = readFileSync(new URL(runtime.version, root), "utf8").trim();
  const dest = new URL(verificationDir + "/", root);
  mkdirSync(dest, { recursive: true });
  writeFileSync(new URL("jupas-requirements.json", dest), JSON.stringify({
    cycle, version, fingerprint: initialInputs, programmes, profiles: cases.length, pairs, controls, coreChecks, mismatches,
  }, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await audit();
