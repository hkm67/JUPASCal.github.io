// Published files only. Staged inputs and historical snapshots never enter dist.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleWorkbook } from "./workbook_2027.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(resolve(root, path), "utf8");
export const defaultCycle = JSON.parse(read("package.json")).admissionCycle;
export const cycle = process.env.JUPAS_CYCLE || defaultCycle;
if (!["2026", "2027"].includes(cycle)) throw new Error("Unsupported JUPAS admission cycle");
export const cohort = String(Number(cycle) - 1);
export const shareCard = `src/assets/og-image-${cycle}.png`;
export const outputDir = cycle === defaultCycle ? "dist" : `build/site-${cycle}`;
export const verificationDir = cycle === "2026" ? "build/verification" : `build/verification-${cycle}`;
export const publicTemplates = new Map([
  ["404.html", "text/html"], ["llms.txt", "text/plain"], ["manifest.webmanifest", "application/manifest+json"],
]);

export function fillYears(text) {
  return text.replaceAll("{{entryYear}}", cycle).replaceAll("{{cohortYear}}", cohort);
}

export const runtime = {
  programmes: `data/processed/JUPAS_${cycle}_Unified_Data.json`,
  version: `data/processed/JUPAS_${cycle}_Unified_Data.version`,
  details: `data/processed/programme_details_${cycle}.json`,
};

export function bundleRuntime() {
  const payload = read(runtime.programmes);
  const programmes = JSON.parse(payload);
  const details = JSON.parse(read(runtime.details));
  const codes = new Set(programmes.map((p) => p.jupas_code));
  if (!programmes.length || codes.size !== programmes.length || codes.size !== Object.keys(details).length ||
      programmes.some((p) => !Object.hasOwn(details, p.jupas_code) || !p[`min_requirements_${cycle}`])) {
    throw new Error(`Programme codes, details or entry requirements are inconsistent for ${cycle}`);
  }
  const version = createHash("sha1").update(payload).digest("hex").slice(0, 12);
  if (version !== read(runtime.version).trim()) throw new Error("Stale data version. Regenerate the unified dataset.");
  mkdirSync(resolve(root, outputDir), { recursive: true });
  copyFileSync(resolve(root, shareCard), resolve(root, outputDir, "og-image.png"));
  if (cycle === "2027") {
    const excel = resolve(root, outputDir, "excel");
    mkdirSync(excel, { recursive: true });
    bundleWorkbook(excel);
  }
  for (const name of publicTemplates.keys()) {
    writeFileSync(resolve(root, outputDir, name), fillYears(read("public/" + name)));
  }
  for (const path of [...Object.values(runtime), "data/raw/subjects.canonical.json", "CNAME"]) {
    const dest = resolve(root, outputDir, path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(resolve(root, path), dest);
  }
  console.log(`Bundled ${codes.size} programmes for ${cycle} entry, data version ${version}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) bundleRuntime();
