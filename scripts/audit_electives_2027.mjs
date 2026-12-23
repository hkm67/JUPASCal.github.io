// Complete one-subject-at-a-time sweep of the available ApL titles, language
// certificates and result levels. This checks how the app interprets the
// encoded rules. Institutional calculator comparisons are separate tests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const rows = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2027_Unified_Data.json", root)));
const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL("src/lib/", root)),
    contents: ['subjects', 'calculator', 'categoryC', 'scoreBasis'].map(name => `export * from "./${name}"`).join("\n") },
  bundle: true, platform: "node", format: "esm", write: false, define: { __ADMISSION_CYCLE__: '"2027"' },
});
const engine = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const { calculateScore, categoryCLevelOptions, electiveCanTake, entryPolicy, CAT_B_SUBJECTS, CAT_C_SUBJECTS,
  CORE_SUBJECTS, courseIdentity, APL_GRADES } = engine;
const any = { subjects: ["Any"], grade: "2", count: 1 };
const biology = { ...any, subjects: ["Biology"] };
const core = Object.fromEntries(CORE_SUBJECTS.map((s, i) => [s, i === 3 ? "A" : "4"]));
const applicant = { ...core, Biology: "3", Economics: "3" };
const accepts = (policy, subject) => policy === "any" || Array.isArray(policy) && policy.includes(subject);
const isListed = (calc, subject) => calc.allCandidates.find(c => c.subject === subject);
const aplCount = new Set(CAT_B_SUBJECTS.map(courseIdentity)).size;
assert.equal(rows.length, 432);
assert.equal(CAT_B_SUBJECTS.length, 106);
assert.equal(aplCount, 104);
assert.equal(CAT_C_SUBJECTS.length, 6);
assert.deepEqual(APL_GRADES.filter(Boolean), ["Attained with Distinction (II)", "Attained with Distinction (I)", "Attained", "U"]);
const ranges = new Map(CAT_C_SUBJECTS.map(s => [s, categoryCLevelOptions(s)]));
let applied = 0, language = 0, languageMinima = 0, combined = 0;

function mappedApLLevel(p, grade) {
  if (grade === APL_GRADES[1]) return 4;
  if (grade === APL_GRADES[2] && p.apl_min_level !== "dist2") return 3;
  if (grade !== "Attained") return 0;
  return p.apl_min_level === "attained" ? 2 : p.apl_min_level === "l3" ? 3 : 0;
}

function pointsForLanguage(p, subject, level) {
  if (p.category_c_policy === "none" || p.category_c_policy === "score_excluded" || level === "U") return 0;
  if (p.jupas_code.startsWith("JSSY")) {
    const minimum = ["B2", "B2", "N2", "Grade 4", "B2", "C"][CAT_C_SUBJECTS.indexOf(subject)];
    const options = ranges.get(subject);
    return options.indexOf(level) <= options.indexOf(minimum) ? 2 : 0;
  }
  const levels = p.score_conversion_table.category_c_by_language?.[subject];
  assert.ok(levels, p.jupas_code + " missing scale for " + subject);
  return levels[level] ?? 0;
}

function entryLevel(p, subject, grade) {
  const policy = p.category_c_policy;
  if (grade === "U" || policy === "none" || policy === "elective_cat_a_only") return 0;
  const override = p.category_c_eligibility_levels?.[subject]?.[grade];
  if (override !== undefined) return override;
  if (p.jupas_code.startsWith("JSSY")) return pointsForLanguage(p, subject, grade);
  if (p.institution === "SSSDP" && policy === "score_excluded") return 2;
  // HKU can accept the converted level for the elective even on
  // programmes that do not use the qualification in the score.
  return p.score_conversion_table.category_c_by_language[subject][grade] ?? 0;
}

for (const row of rows) {
  const code = row.jupas_code;
  for (const year of ["2026", "2027"]) {
    const p = year === "2026" ? row : entryPolicy(row);
    const base = p.score_conversion_table.category_a;
    for (const subject of CAT_B_SUBJECTS) {
      const allowed = accepts(p.apl_policy, subject);
      const satisfies = accepts(p.apl_eligibility_policy ?? p.apl_policy, subject);
      for (const grade of APL_GRADES.filter(Boolean)) {
        const context = [code, year, subject, grade].join(" ");
        const level = mappedApLLevel(p, grade);
        const calc = calculateScore({ ...applicant, [subject]: grade }, row, year);
        const candidate = isListed(calc, subject);
        const expected = allowed && !p.apl_advisory_only && level ? base[level] : 0;
        assert.equal(candidate?.basePoints ?? 0, expected, context);
        if (candidate?.used && p.apl_bonus_only) assert.ok(candidate.isBonus, context);
        assert.equal(Boolean(calc.recognizedApL?.includes(subject)),
          Boolean(p.apl_advisory_only && allowed && level > 0), context);
        if (year === "2027") {
          assert.equal(electiveCanTake(biology, subject, grade, p), false, context);
          for (let need = 2; need <= 4; need++) {
            assert.equal(electiveCanTake({ ...any, grade: String(need) }, subject, grade, p),
              satisfies && !p.apl_bonus_only && !p.apl_advisory_only && level >= need, context + " minimum " + need);
          }
        }
        applied++;
      }
    }
    for (const [subject, levels] of ranges) {
      for (const grade of [...levels, "U"]) {
        const context = [code, year, subject, grade].join(" ");
        const calc = calculateScore({ ...applicant, [subject]: grade }, row, year);
        const candidate = isListed(calc, subject);
        const expected = pointsForLanguage(p, subject, grade);
        assert.equal(candidate?.basePoints ?? 0, expected, context);
        if (year === "2027") {
          assert.equal(electiveCanTake(biology, subject, grade, p), false, context);
          const level = entryLevel(p, subject, grade);
          for (const need of [2, 3]) {
            assert.equal(electiveCanTake({ ...any, grade: String(need) }, subject, grade, p),
              level >= need, context + " minimum " + need);
            languageMinima++;
          }
        }
        language++;
      }
    }
    // Deliberately over-supply languages to catch caps before bonuses and
    // in sequential formula paths. This is a stress case, not a sitting.
    const all = { ...applicant, ...Object.fromEntries([...ranges].map(([name, levels]) => [name, levels[0]])) };
    const scores = [all, Object.fromEntries(Object.entries(all).reverse())].map(g => calculateScore(g, row, year));
    assert.equal(scores[0].totalScore, scores[1].totalScore, code + " language order");
    assert.ok(scores[0].selected.filter(c => ranges.has(c.subject)).length <= (p.category_c_max ?? 1), code);
    combined++;
  }
}
assert.equal(languageMinima, rows.length * 37 * 2);
console.log(`Passed ${applied} ApL, ${language} language score, ${languageMinima} language minimum and ${combined} combined checks.`);
