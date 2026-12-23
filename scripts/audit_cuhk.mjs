// CUHK entry requirements, Useful Information for JUPAS Applicants (2026), p. 11.
// Exercise the same eligibility path as Browse, including extra eligibility checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildDefines } from "./utils/build_defines.mjs";

const root = new URL("../", import.meta.url);
const data = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2026_Unified_Data.json", root), "utf8"));
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("src/lib/results.ts", root))],
  bundle: true, write: false, platform: "node", format: "esm", define: buildDefines,
});
const { buildProgrammeResult } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const core = {
  "Chinese Language": "3",
  "English Language": "3",
  "Mathematics (Compulsory Part)": "3",
  "Citizenship and Social Development": "Attained",
};
const cases = [
  ["JS4525", { Biology: "5", Physics: "5" }, false],
  ["JS4525", { Chemistry: "2", Biology: "5", Physics: "5" }, false],
  ["JS4525", { Chemistry: "3" }, false],
  ["JS4525", { Chemistry: "3", Physics: "3" }, true],
  ["JS4725", { Biology: "3", Physics: "3" }, true],
  ["JS4725", { Chemistry: "3", Physics: "3" }, true],
  ["JS4725", { Biology: "5", Physics: "5", "English Language": "2" }, false],
  ["JS4725", { Economics: "5", Physics: "5", "English Language": "5" }, false],
];

for (const [code, grades, expected] of cases) {
  const programme = data.find((p) => p.jupas_code === code);
  assert.ok(programme, `Missing ${code}`);
  const { eligibility } = buildProgrammeResult(programme, { ...core, ...grades });
  assert.equal(eligibility.eligible, expected, `${code} ${JSON.stringify(grades)}`);
}
console.log(`PASS — ${cases.length} CUHK eligibility cases`);
