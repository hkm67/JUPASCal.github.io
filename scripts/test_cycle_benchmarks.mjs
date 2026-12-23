// Cross-checks for corrections to the historical comparison and annual-change display.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const root = new URL("../", import.meta.url);
const rows = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2026_Unified_Data.json", root), "utf8"));
const programmes = Object.fromEntries(rows.map(p => [p.jupas_code, p]));
const { outputFiles } = await build({
  stdin: { contents: 'export * from "./results"; export { getScoreBand } from "./analysis"; export { calculateScore } from "./calculator";',
    resolveDir: fileURLToPath(new URL("src/lib/", root)) },
  bundle: true, write: false, platform: "node", format: "esm",
  define: { __ADMISSION_CYCLE__: '"2026"', __PROGRAMME_COUNT__: "422" },
});
const { effectiveBenchmarks, buildComparisons, buildProgrammeResult, calculateScore, getScoreBand, getBenchmarkBand, bandLabelKey } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("CUHK JS4018 only recognizes a listed Applied Learning distinction as a possible bonus", () => {
  const current = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2027_Unified_Data.json", root), "utf8"));
  // CUHK Useful Information, † footnote, and the ApL subject tables in both years.
  const subject = "Practical Translation (CHI-ENG)";
  const grades = { "Chinese Language": "5", "English Language": "5", "Mathematics (Compulsory Part)": "5",
    "Citizenship and Social Development": "A", Biology: "4" };
  for (const p of [programmes.JS4018, current.find(r => r.jupas_code === "JS4018")]) {
    const baseline = buildProgrammeResult(p, grades);
    for (const [grade, recognized] of [["U", false], ["Attained", false],
      ["Attained with Distinction (I)", true], ["Attained with Distinction (II)", true]]) {
      const { calculation, eligibility } = buildProgrammeResult(p, { ...grades, [subject]: grade });
      assert.deepEqual(calculation.recognizedApL ?? [], recognized ? [subject] : []);
      assert.equal(calculation.totalScore, baseline.calculation.totalScore);
      assert.equal(eligibility.eligible, baseline.eligibility.eligible);
    }
  }
});

test("non-monotonic rankings retain their original profiles but compare only the published mean", () => {
  const original = {
    JS2370: [22, 20.8, 21.85], JS2950: [19.75, 18.75, 19.73],
    JS3569: [190, 178, 200], JS3624: [279.5, 278, 285.6],
  };
  assert.deepEqual(rows.filter(r => r.comparison_mean_only).map(r => r.jupas_code).sort(), Object.keys(original));
  for (const [code, [lq, median, mean]] of Object.entries(original)) {
    const programme = programmes[code];
    const scores = programme.scores_2025;
    assert.deepEqual([scores.lq, scores.median, scores.mean], [lq, median, mean]);
    assert.deepEqual(effectiveBenchmarks(programme), { lq: null, median: mean, uq: null, source: "mean" });
    assert.deepEqual(buildComparisons(mean, programme).map(c => [c.key, c.delta]), [["mean", 0]]);
    for (const above of [false, true]) {
      const totalScore = above ? mean : mean - 0.01;
      const result = { programme, calculation: { totalScore } };
      assert.equal(bandLabelKey(getBenchmarkBand(totalScore, programme), result), above ? "band.aboveMean" : "band.belowMean");
      assert.equal(getScoreBand(result), above ? "mean" : "below-mean");
    }
  }
});

test("annual change notices distinguish real formula revisions from equivalent module pools", () => {
  const removed = code => programmes[code].year_changes.items
    .filter(item => item.type === "compulsory_removed").map(item => item.subject).sort();
  const chi = "Chinese Language", eng = "English Language", math = "Mathematics (Compulsory Part)";
  for (const code of ["JS1000", "JS1007", "JS1018"]) assert.deepEqual(removed(code), [chi]);
  for (const code of ["JS1017", "JS1019", "JS1026", "JS1027"]) assert.deepEqual(removed(code), [chi, eng]);
  assert.deepEqual(removed("JS1001"), [chi, eng, math]);
  assert.deepEqual(removed("JS4903"), [chi, math]);
  assert.deepEqual(programmes.JS6602.year_changes.items, [{ type: "formula_count", from_id: "best6", to_id: "best5" }]);
  assert.equal(programmes.JS4238.year_changes, undefined);
  assert.equal(programmes.JS4428.year_changes, undefined);
  for (const s of ["Biology", "Chemistry", "Physics", "Business, Accounting and Financial Studies",
    "Economics", "Information and Communication Technology"]) {
    assert.equal(programmes.JS4428.subject_weights_2026[s], 1.5);
  }
  assert.equal(programmes.JS4264.faculty, "LAW");
});

test("HKUST cent rounding applies before the comparison with the published median", () => {
  const result = buildProgrammeResult(programmes.JS5118, {
    "Chinese Language": "4", "English Language": "5", "Mathematics (Compulsory Part)": "5**",
    "Citizenship and Social Development": "A", History: "3", Music: "2", Physics: "5**",
    "Tourism and Hospitality Studies": "5**",
  });
  assert.equal(result.calculation.totalScore, 43.13);
  assert.equal(result.band, "above-median");
  assert.equal(result.comparisons.find(c => c.key === "median").delta, 0);
});

test("HKU language footnotes restrict scoring before Best Five and bonuses", () => {
  const module = "Mathematics Extended Part (Module 1)";
  const language = "Japanese: Japanese-Language Proficiency Test";
  const grades = { "Chinese Language": "4", "English Language": "4", "Mathematics (Compulsory Part)": "4",
    "Citizenship and Social Development": "A", Biology: "3", [module]: "5", [language]: "N1" };
  const limited = rows.filter(p => p.institution === "HKU" &&
    p.calculation_constraints.some(c => c.type === "best_of_math_extended_or_category_c"));
  assert.equal(limited.length, 19);
  for (const p of limited) {
    for (const year of ["2025", "2026"]) {
      for (const [m, lang] of [["5", "N1"], ["5**", "N3"], ["4", "N3"]]) {
        const result = calculateScore({ ...grades, [module]: m, [language]: lang }, p, year);
        assert.equal(result.selected.filter(c => [module, language].includes(c.subject)).length, 1, p.jupas_code);
      }
    }
  }
  for (const code of ["JS6004", "JS6418"]) {
    assert.equal(buildProgrammeResult(programmes[code], grades).calculation.totalScore, 23.5);
  }
  const both = { ...grades, "Chinese Language": "5", "English Language": "5", "Mathematics (Compulsory Part)": "5" };
  for (const code of ["JS6248", "JS6303"]) {
    assert.equal(buildProgrammeResult(programmes[code], both).calculation.totalScore, 30.5);
    assert.equal(calculateScore(both, programmes[code], "2026").totalScore, code === "JS6248" ? 25 : 30.5);
  }
});

test("CSD Attained and A give the same result when Liberal Studies is also present", () => {
  const current = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2027_Unified_Data.json", root), "utf8"));
  const grades = { "Chinese Language": "3", "English Language": "3", "Mathematics (Compulsory Part)": "2",
    Biology: "3", History: "3", "Liberal Studies": "1" };
  for (const p of current) {
    const run = csd => {
      const { calculation, eligibility } = buildProgrammeResult(p, { ...grades, "Citizenship and Social Development": csd });
      return [calculation.totalScore, eligibility.eligible];
    };
    assert.deepEqual(run("Attained"), run("A"), p.jupas_code);
    if (p.jupas_code === "JSSV09") assert.deepEqual(run("Attained"), [13, true]);
  }
});
