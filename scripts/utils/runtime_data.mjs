// Published files only. Staged inputs and historical snapshots never enter dist.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(resolve(root, path), "utf8");
export const cycle = JSON.parse(read("package.json")).admissionCycle;
if (!/^20\d\d$/.test(cycle)) throw new Error("Invalid admissionCycle in package.json");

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
  for (const path of [...Object.values(runtime), "data/raw/subjects.canonical.json", "CNAME"]) {
    const dest = resolve(root, "dist", path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(resolve(root, path), dest);
  }
  console.log(`Bundled ${codes.size} programmes for ${cycle} entry, data version ${version}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) bundleRuntime();
