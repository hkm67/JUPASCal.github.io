// Validate the displayed score and the final entry verdict of every programme.
// Programmes without a 2025 benchmark use their 2026 entry formula.
// validate.py compares these results with an independent LibreOffice recalculation.
//   node scripts/excel/oracle.mjs
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url).pathname;

async function load(entry) {
  const r = await build({
    entryPoints: [ROOT + entry], bundle: true, write: false, format: "esm", platform: "node",
    logLevel: "silent", define: { __ADMISSION_CYCLE__: '"2026"' },
  });
  return import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].text).toString("base64"));
}

const { buildProgrammeResult } = await load("src/lib/results.ts");
const data = JSON.parse(readFileSync(ROOT + "data/processed/JUPAS_2026_Unified_Data.json", "utf8"));
const students = JSON.parse(readFileSync(ROOT + "scripts/excel/test_students.json", "utf8"));
const registry = JSON.parse(readFileSync(ROOT + "data/raw/subjects.canonical.json", "utf8"));

// The old template maps each language's grade choices to AB11 onwards.
// Urdu A, A+ and A++ share one choice. A single Biology result makes the
// language pivotal for both the score and the second elective.
const european = ["C2", "C1", "B2", "B1", "A2"];
const languages = [
  ["French", "法語", european], ["German", "德語", european], ["Spanish", "西班牙語", european],
  ["Japanese", "日語", ["N1", "N2", "N3"]],
  ["Korean", "韓語", ["Grade 6", "Grade 5", "Grade 4", "Grade 3"]],
  ["Urdu", "烏爾都語", ["A", "B++", "B+", "B", "C", "D", "E"]],
];
const additional = languages.flatMap(([language, zh, grades]) => {
  const en = registry.category_c.find(s => s.startsWith(language + ":"));
  if (!en) throw new Error("Missing language " + language);
  return grades.map((grade, i) => ({
    name: language + "-" + grade.replace(" ", ""), cores: { chi: "4", eng: "4", math: "4" },
    electives: [{ en: "Biology", zh: "生物", grade: "4" }],
    lang: { en, zh, grade, row: 11 + i },
  }));
});
students.push(...additional);

function tsGrades(s) {
  const g = {
    "Chinese Language": s.cores.chi,
    "English Language": s.cores.eng,
    "Mathematics (Compulsory Part)": s.cores.math,
    "Citizenship and Social Development": "A",
  };
  if (s.m12) g[`Mathematics Extended Part (Module ${s.m12.module})`] = s.m12.grade;
  for (const e of s.electives) g[e.en] = e.grade;
  if (s.lang) g[s.lang.en] = s.lang.grade;
  return g;
}

const out = {}, entry = {};
for (const s of students) {
  const g = tsGrades(s);
  out[s.name] = {};
  entry[s.name] = {};
  for (const p of data) {
    const { calculation, eligibility } = buildProgrammeResult(p, g);
    if (!Number.isFinite(calculation.totalScore) || typeof eligibility.eligible !== "boolean") {
      throw new Error(`No valid score or verdict for ${s.name} ${p.jupas_code}`);
    }
    out[s.name][p.jupas_code] = calculation.totalScore;
    entry[s.name][p.jupas_code] = Number(eligibility.eligible);
  }
}
writeFileSync(ROOT + "build/oracle_scores.json", JSON.stringify(out));
writeFileSync(ROOT + "build/oracle_eligibility.json", JSON.stringify({ entry, additional }));
console.log(`Oracle scores and eligibility for ${students.length} students × ${data.length} programmes.`);
