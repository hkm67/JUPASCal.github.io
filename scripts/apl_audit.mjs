// Category B (Applied Learning) consistency audit. Verifies the ApL model is
// COMPLETE and INTERNALLY CONSISTENT across every programme — coverage, per-
// institution invariants (policy kind / max / min-level / flags), conversion-table
// presence, restricted-list canonical-ness, PolyU weight injection, EdUHK ×1.5,
// HKUST bonus-only, SSSDP per-offering — plus a live calculator + eligibility sweep
// over all 422 programmes. Run after every data regen:  npm run audit:apl
// Exits non-zero on any issue. Authoritative policy: docs/manuals/APL_POLICY.md.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const ROOT = new URL("..", import.meta.url).pathname;

async function load(entry) {
  const r = await build({ entryPoints: [ROOT + entry], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  return import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].text).toString("base64"));
}
const calc = await load("src/lib/calculator.ts");
const data = JSON.parse(readFileSync(ROOT + "data/processed/JUPAS_2026_Unified_Data.json", "utf8"));
const reg = JSON.parse(readFileSync(ROOT + "data/raw/subjects.canonical.json", "utf8"));
const catb = new Set(reg.category_b);
const byc = Object.fromEntries(data.map((p) => [p.jupas_code, p]));

const issues = [];
const flag = (cat, msg) => issues.push(`[${cat}] ${msg}`);
const kind = (pol) => (pol === undefined ? "unset" : pol === "none" ? "none" : pol === "any" ? "any" : "list");

// Per-institution invariant spec (mirrors docs/manuals/APL_POLICY.md).
const SPEC = {
  HKU: { kinds: ["none"], min: null, max: 1 },
  CUHK: { kinds: ["none", "any", "list"], min: null, max: 1 }, // advisory-only (not scored)
  HKUST: { kinds: ["none", "any"], min: "dist1", max: 1 },
  PolyU: { kinds: ["none", "list"], min: "dist1", max: 1 },
  CityUHK: { kinds: ["none", "any"], min: "dist1", max: 1 },
  HKBU: { kinds: ["none", "any", "list"], min: "dist1", max: 1 },
  LingnanU: { kinds: ["none", "any", "list"], min: "l3", max: 1 },
  EdUHK: { kinds: ["none", "any"], min: "dist1", max: 1 },
  HKMU: { kinds: ["none", "any"], min: "attained", max: 2 },
  SSSDP: { kinds: ["none", "any"], min: null, max: null }, // per offering inst (below)
};
const HKUST11 = new Set(["JS5101", "JS5102", "JS5103", "JS5118", "JS5181", "JS5411", "JS5412", "JS5711", "JS5811", "JS5812", "JS5813"]);
const SSSDP_OFF = {
  HKMU: { max: 2, min: "attained" }, HKSYU: { max: 1, min: "dist1" }, SFU: { max: 2, min: "attained" },
  "VTC-THEi": { max: 1, min: "attained" }, HSUHK: { max: 1, min: "attained" }, TWC: { max: 1, min: "attained" },
  UOWCHK: { max: 1, min: "attained" }, HKCHC: { max: 1, min: "attained" },
};

// ── 1. data invariants ──
for (const p of data) {
  const inst = p.institution, pol = p.apl_policy, code = p.jupas_code;
  if (inst === "SSSDP") {
    const academicOnly = ["JSSA01", "JSSA03", "JSSC02", "JSST01"].includes(code);
    const entryOnly = code.startsWith("JSST") && !academicOnly;
    if ((pol === "none") !== (academicOnly || entryOnly) || (p.entry_apl_policy === "any") !== entryOnly) {
      flag("sssdp-apl", `${code}: expected separate provider entry and score recognition`);
    }
  }
  if (pol === undefined) flag("coverage", `${code} ${inst}: no apl_policy`);
  const spec = SPEC[inst];
  if (!spec) { flag("inst", `${code}: unhandled institution ${inst}`); continue; }
  if (!spec.kinds.includes(kind(pol)) && kind(pol) !== "unset") flag("policy-kind", `${code} ${inst}: kind ${kind(pol)} not in ${spec.kinds}`);
  if (pol && pol !== "none") {
    const ml = p.apl_min_level ?? "dist1", mx = p.apl_max ?? 1;
    if (inst === "SSSDP") {
      const m = /Offered by ([^:]+):/.exec(p.name_en || "");
      const off = m ? m[1].trim() : "?";
      const e = SSSDP_OFF[off];
      if (!e) flag("sssdp-off", `${code}: unknown offering inst ${off}`);
      else { if (mx !== e.max) flag("sssdp-max", `${code} ${off}: max ${mx} != ${e.max}`); if (ml !== e.min) flag("sssdp-min", `${code} ${off}: min ${ml} != ${e.min}`); }
    } else if (inst === "EdUHK") {
      const want = (p.name_en || "").includes("Higher Diploma") ? 2 : 1;
      if (mx !== want) flag("max", `${code} EdUHK: max ${mx} != ${want}`);
      if (ml !== spec.min) flag("min", `${code} EdUHK: min ${ml} != ${spec.min}`);
    } else {
      if (spec.max && mx !== spec.max) flag("max", `${code} ${inst}: max ${mx} != ${spec.max}`);
      if (spec.min && ml !== spec.min) flag("min", `${code} ${inst}: min ${ml} != ${spec.min}`);
    }
    // conversion table must carry the levels ApL needs
    const ca = (p.score_conversion_table || {}).category_a || {};
    const need = ["4", "3"]; if ((p.apl_min_level) === "attained") need.push("2");
    for (const lv of need) if (!(lv in ca)) flag("conv", `${code} ${inst}: missing Cat-A level ${lv}`);
    // restricted lists canonical + PolyU weights injected
    if (Array.isArray(pol)) {
      if (!pol.length) flag("emptylist", `${code}: empty restricted list`);
      for (const s of pol) if (!catb.has(s)) flag("noncanon", `${code}: ${s} not canonical`);
      if (inst === "PolyU") { const w = p.subject_weights_2025 || {}; for (const s of pol) if (!(s in w)) flag("polyu-weight", `${code}: ${s} has no injected weight`); }
    }
  }
  // HKUST bonus-only flag integrity
  if (p.apl_bonus_only) { if (!HKUST11.has(code)) flag("hkust-bonus", `${code}: apl_bonus_only but not one of the 11`); if (pol !== "any") flag("hkust-bonus", `${code}: bonus_only but policy ${pol}`); }
  if (HKUST11.has(code) && !p.apl_bonus_only) flag("hkust-bonus", `${code}: expected apl_bonus_only`);
}
// EdUHK: no leftover "Specified ApL" stub
for (const p of data) if (p.institution === "EdUHK") for (const k of Object.keys(p.subject_weights_2025 || {})) if (k.includes("Specified ApL")) flag("eduhk-stub", `${p.jupas_code}: leftover ${k}`);

// ── 2. calculator + eligibility sweep ──
const base = { "Chinese Language": "4", "English Language": "4", "Mathematics (Compulsory Part)": "4", "Citizenship and Social Development": "Attained", "Biology": "4", "Chemistry": "3" };
const cores = { "Chinese Language": "5", "English Language": "5", "Mathematics (Compulsory Part)": "5", "Citizenship and Social Development": "Attained" };
const D2 = "Attained with Distinction (II)";
for (const p of data) {
  const pol = p.apl_policy;
  const apl = Array.isArray(pol) ? pol[0] : "AI and Robotics";
  let rN, rA, e;
  try { rN = calc.calculateScore(base, p, "2025"); rA = calc.calculateScore({ ...base, [apl]: D2 }, p, "2025"); e = calc.checkEligibility({ ...cores, [apl]: D2 }, p.min_requirements_2026 || {}, p); }
  catch (err) { flag("crash", `${p.jupas_code}: ${err.message}`); continue; }
  const inCand = rA.allCandidates.some((c) => c.subject === apl);
  const aplFillsElective = e.details.some((r) => /elect/i.test(r.label) && r.pass && String(r.got).includes("Distinction (II)"));
  if (pol === undefined || pol === "none") {
    if (inCand) flag("none-scored", `${p.jupas_code} ${p.institution}: ApL scored despite ${pol}`);
    if (Math.abs(rA.totalScore - rN.totalScore) > 1e-9) flag("none-delta", `${p.jupas_code}: score changed despite none`);
    // TWC accepts an ApL pass for entry on some programmes. Its historical
    // score table assigns no ApL points. JSST03/08 have named subject pools.
    const permitsSample = p.entry_apl_policy === "any" && p.min_requirements_2026.elect1.subjects.includes("Any");
    if (aplFillsElective !== permitsSample) flag("none-elig", `${p.jupas_code}: unexpected ApL entry result for ${apl}`);
    continue;
  }
  if (p.apl_advisory_only) { // CUHK: recognised (note) but NOT scored, NOT eligibility
    if (inCand) flag("advisory-scored", `${p.jupas_code}: advisory ApL was scored`);
    if (Math.abs(rA.totalScore - rN.totalScore) > 1e-9) flag("advisory-delta", `${p.jupas_code}: score changed despite advisory`);
    if (aplFillsElective) flag("advisory-elig", `${p.jupas_code}: advisory ApL filled an elective`);
    if (!(rA.recognizedApL || []).includes(apl)) flag("advisory-note", `${p.jupas_code}: recognizedApL missing ${apl}`);
    for (const [grade, expected] of [["Attained with Distinction (I)", true], ["Attained", false], ["U", false]]) {
      const result = calc.calculateScore({ ...base, [apl]: grade }, p, "2025");
      if (Boolean(result.recognizedApL?.includes(apl)) !== expected) {
        flag("advisory-note", `${p.jupas_code}: ${apl} incorrect advice for ${grade}`);
      }
    }
    continue;
  }
  if (!inCand) { flag("accept-missing", `${p.jupas_code} ${p.institution}: accepts ${apl} but not a candidate`); continue; }
  const cand = rA.allCandidates.find((c) => c.subject === apl);
  const expL4 = (p.score_conversion_table.category_a || {})["4"];
  if (expL4 !== undefined && cand.basePoints !== expL4) flag("conv-D2", `${p.jupas_code} ${p.institution}: D2 base ${cand.basePoints} != L4 ${expL4}`);
  if (p.apl_bonus_only) {
    const sel = rA.selected.find((c) => c.subject === apl);
    if (sel && !sel.isBonus) flag("hkust-best5", `${p.jupas_code}: bonus-only ApL in Best-5`);
    if (aplFillsElective) flag("bonus-elig", `${p.jupas_code}: bonus-only ApL filled an elective`);
  }
}

// The eligible courses can change between a historical comparison and the
// current entry year, even when the formula and the grade floor stay the same.
// Test every selectable 2026 title across all three grades and U.
const available = reg.category_b.filter(s => !Object.hasOwn(reg.category_b_legacy_codes, s) &&
  (reg.category_b_available_from[s] ?? 0) <= 2026);
const active = { ...cores, Biology: "5**", "Citizenship and Social Development": "A" };
// The 2026 THEi programme pages name relevant courses for entry. The
// 2025 comparison table uses a separate, general elective definition.
const thei = JSON.parse(readFileSync(ROOT + "Reference(2026)/SSSDP/thei_apl_2026.json", "utf8"));
for (const p of data.filter(p => p.jupas_code.startsWith("JSSV"))) {
  const allowed = thei[p.jupas_code].apl_policy;
  for (const subject of available) {
    for (const grade of ["Attained", "Attained with Distinction (I)", D2]) {
      const grades = { ...cores, [subject]: grade };
      const recognised = allowed === "any" || allowed.includes(subject);
      const match = calc.checkEligibility(grades, p.min_requirements_2026, p);
      const counts = p.min_requirements_2026.elect1.subjects.includes("Any") && recognised;
      if (match.eligible !== counts) flag("thei-entry", `${p.jupas_code}: ${subject} ${grade}`);
      for (const year of ["2025", "2026"]) {
        const score = calc.calculateScore(grades, p, year);
        if (score.selected.some(s => s.subject === subject) !== (year === "2025" || recognised)) {
          flag("thei-score", `${p.jupas_code} ${year}: ${subject} ${grade}`);
        }
      }
    }
  }
}
const pairs = { "2025": 0, "2026": 0 };
let checked = 0;
for (const p of data.filter(row => row.institution === "PolyU")) {
  const policies = { "2025": p.apl_policy, "2026": p.entry_apl_policy ?? p.apl_policy };
  for (const course of available) {
    const accepted = year => Array.isArray(policies[year]) && policies[year].includes(course);
    for (const year of Object.keys(pairs)) if (accepted(year)) pairs[year]++;
    for (const grade of ["U", "Attained", "Attained with Distinction (I)", D2]) {
      const student = { ...active, [course]: grade };
      const distinction = grade.includes("Distinction");
      const match = calc.checkEligibility(student, p.min_requirements_2026, p);
      const fills = match.details.some(d => /elect/i.test(d.label) && d.got === grade);
      if (fills !== (distinction && accepted("2026"))) {
        flag("polyu-entry", `${p.jupas_code} ${course} ${grade}: incorrect eligibility`);
      }
      for (const year of Object.keys(pairs)) {
        const score = calc.calculateScore(student, p, year);
        const contribution = score.allCandidates.find(item => item.subject === course);
        if (Boolean(contribution?.weightedScore) !== (accepted(year) && distinction) ||
            (contribution?.weightedScore && contribution.multiplier !== p["subject_weights_" + year][course])) {
          flag("polyu-score", `${p.jupas_code} ${course} ${grade}: check ${year} weights`);
        }
      }
      checked++;
    }
  }
}
if (pairs["2025"] !== 117 || pairs["2026"] !== 129) flag("polyu-lists", JSON.stringify(pairs));
console.log(`Checked ${checked} PolyU course-grade combinations across both scoring years.`);

// HKBU Communication's 2026 ApL table and the EdUHK 2026 recognition
// table (pp. 1–2). Keep the comparison year independent of entry weights.
const threes = { "Chinese Language": "3", "English Language": "3",
  "Mathematics (Compulsory Part)": "3", "Citizenship and Social Development": "A" };
const communication = byc.JS2310;
const weightedApL = Object.keys(communication.subject_weights_2026).filter(course => catb.has(course));
if (weightedApL.length !== 15) flag("hkbu-communication", "Expected 15 weighted courses available in 2026");
for (const [course, weight] of [
  ["AI in Business", 1.3], ["Digital Brand Communication", 1.25],
  ["Digital Media and Radio Production", 1.15], ["Practical Translation (CHI-ENG)", 1.1],
]) {
  // Two languages at ×1.25, Maths and History at 3, and a Distinction II.
  const grades = { ...threes, History: "3", [course]: D2 };
  for (const [year, multiplier] of [["2025", 1], ["2026", weight]]) {
    const score = calc.calculateScore(grades, communication, year).totalScore;
    if (Math.abs(score - (13.5 + 4 * multiplier)) > 1e-8) flag("hkbu-communication", year + " " + course + " " + score);
  }
}
for (const [code, subject, courses] of [
  ["JS8007", "Economics", ["Accounting for e-Business", "AI in Business"]],
  ["JS8013", "History", ["Innovation and Entrepreneurship", "Child Care and Development", "Child Care and Education"]],
]) {
  for (const course of courses) {
    // Only the higher mark receives ×1.5. Check ties and both directions.
    for (const [level, total] of [["3", 18], ["4", 19], ["5", 20.5]]) {
      const grades = { ...threes, [subject]: level, [course]: D2 };
      for (const year of ["2025", "2026"]) {
        const score = calc.calculateScore(grades, byc[code], year).totalScore;
        if (score !== total) flag("eduhk-shared", `${code} ${year} ${level} ${course} scored ${score}`);
      }
    }
  }
}

// ── report ──
const counts = {};
for (const p of data) { const k = `${p.institution}`; (counts[k] ??= {}); counts[k][kind(p.apl_policy)] = (counts[k][kind(p.apl_policy)] || 0) + 1; }
console.log("ApL policy by institution:");
for (const inst of Object.keys(SPEC)) console.log(`  ${inst.padEnd(9)} ${JSON.stringify(counts[inst])}`);
if (issues.length) {
  console.log(`\n✗ ${issues.length} ISSUE(S):`);
  issues.slice(0, 60).forEach((i) => console.log("  " + i));
  process.exit(1);
}
console.log(`\n✓ ApL model consistent — ${data.length} programmes, 0 issues.`);
