// Read the same TypeScript modules and subject registry as the 2027 app.
// Node strips types itself. The short-lived resolver supplies Vite's extension
// and JSON handling only for local app imports, then removes itself.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const library = new URL("../../src/lib/", import.meta.url).href;

async function loadApp() {
  const hooks = registerHooks({
    resolve(path, context, next) {
      if (context.parentURL?.startsWith(library) && path.startsWith("./") && !path.endsWith(".json")) {
        return next(path + ".ts", context);
      }
      return next(path, context);
    },
    load(url, context, next) {
      if (url.startsWith(library) && url.endsWith(".ts")) {
        const ts = readFileSync(new URL(url), "utf8");
        const source = "const __ADMISSION_CYCLE__ = 2027;\n" + stripTypeScriptTypes(ts);
        return { format: "module", source, shortCircuit: true };
      }
      if (url.startsWith(new URL("../../data/", import.meta.url).href) && url.endsWith(".json")) {
        return { format: "module", source: "export default " + readFileSync(new URL(url), "utf8"), shortCircuit: true };
      }
      return next(url, context);
    },
  });
  try {
    const names = ["subjects", "subjectsI18n", "calculator", "retake", "results", "scoreBasis", "categoryB", "categoryC"];
    return Object.assign({}, ...await Promise.all(names.map(name => import(library + name + ".ts"))));
  } finally {
    hooks.deregister();
  }
}

export const app = await loadApp();
export const SCHOOLS = {
  CityUHK: "CityU", HKBU: "HKBU", PolyU: "PolyU", CUHK: "CUHK", HKUST: "HKUST",
  HKU: "HKU", LingnanU: "LingU", EdUHK: "EdUHK", HKMU: "HKMU", SSSDP: "SSSDP",
};
const SOURCE = resolve(ROOT, "data/processed/JUPAS_2027_Unified_Data");
export const DATA_VERSION = readFileSync(SOURCE + ".version", "utf8").trim();

export function assertCurrentData() {
  const payload = readFileSync(SOURCE + ".json");
  const current = readFileSync(SOURCE + ".version", "utf8").trim();
  if (DATA_VERSION !== current || createHash("sha1").update(payload).digest("hex").slice(0, 12) !== current) {
    throw new Error("The unified data changed or the version is stale. Check both files and rebuild the workbook.");
  }
  return payload;
}

export function readProgrammes() {
  const json = JSON.parse(assertCurrentData());
  const seen = new Set();
  for (const p of json) {
    if (seen.has(p.jupas_code) || !/^JS[A-Z0-9]{4}$/.test(p.jupas_code) || !SCHOOLS[p.institution]) {
      throw new Error("Invalid programme or institution " + p.jupas_code);
    }
    if (p.admission_year !== 2027 || ![null, 2026].includes(p.benchmark_year) || ![2026, 2027].includes(p.scoring_basis_year)) {
      throw new Error("Check admission and benchmark years for " + p.jupas_code);
    }
    seen.add(p.jupas_code);
  }
  const schools = Object.keys(SCHOOLS);
  if (schools.some(s => !json.some(p => p.institution === s))) throw new Error("Incomplete institution coverage");
  return json.sort((a, b) => schools.indexOf(a.institution) - schools.indexOf(b.institution)
    || a.jupas_code.localeCompare(b.jupas_code, "en"));
}

export const [CHI, ENG, MATH, CSD] = app.CORE_SUBJECTS;
export const LS = app.LS_SUBJECT;
export const MODULES = [app.M1_SUBJECT, app.M2_SUBJECT];
export const DSE = app.DSE_GRADES.filter(Boolean);
export const APL = app.APL_GRADES.filter(Boolean);
export const SUBJECTS = [
  CHI, ENG, MATH, CSD, LS, ...MODULES, ...app.CAT_A_SUBJECTS, ...app.CAT_B_SUBJECTS, ...app.CAT_C_SUBJECTS,
];
export const LEVELS = new Map(SUBJECTS.map(subject => [subject,
  subject === CSD ? ["A", "U"] : app.isCategoryBSubject(subject) ? APL
    : app.isCategoryCSubject(subject) ? app.categoryCLevelOptions(subject).concat("U") : DSE,
]));

// Preserve the familiar 主頁 coordinates. CSD usually carries no points, but
// a few SSSDP providers credit a pass. Keep it in the scoring table.
export const SLOTS = [
  { label: "Chi", row: 8, fixed: CHI },
  { label: "Eng", row: 9, fixed: ENG },
  { label: "Math", row: 10, fixed: MATH },
  { label: "M", row: 12, subjects: MODULES },
  ...[15, 16, 17, 18].map((row, i) => ({ label: "A" + (i + 1), row, subjects: app.CAT_A_SUBJECTS })),
  { label: "B1", row: 20, subjects: app.CAT_B_SUBJECTS },
  { label: "B2", row: 21, subjects: app.CAT_B_SUBJECTS },
  ...[19, 23, 24, 25].map((row, i) => ({ label: "C" + (i + 1), row, subjects: app.CAT_C_SUBJECTS })),
  { label: "CSD", row: 11, fixed: CSD },
  { label: "LS", row: 22, fixed: LS },
];
export const INPUTS = [...SLOTS].sort((a, b) => a.row - b.row);
export const SLOT = Object.fromEntries(SLOTS.map((s, i) => [s.label, i]));
export const LANGUAGES = SLOTS.map((s, i) => s.subjects === app.CAT_C_SUBJECTS ? i : -1).filter(i => i >= 0);
export const LANGUAGE_ROWS = LANGUAGES.map(i => SLOTS[i].row);

export function subjectLabel(name) {
  if (name === LS) return "通識教育  Liberal Studies";
  if (MODULES.includes(name)) return app.shortSubjectName(name);
  const zh = app.localizedShortSubject(name, "zh");
  const en = app.shortSubjectName(name);
  return zh === en ? en : zh + "  " + en;
}
