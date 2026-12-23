// Combine the current standard suite and focused checks into a local review table.
import { readFileSync, writeFileSync } from "node:fs";
import { cycle, runtime } from "./utils/runtime_data.mjs";

const root = new URL("../", import.meta.url);
const dir = new URL("build/verification/", root);
const read = path => JSON.parse(readFileSync(new URL(path, dir), "utf8"));
const profiles = read("standard/summary.json");
const weights = read("weights.json");
const boundaries = read("boundaries.json");
const data = JSON.parse(readFileSync(new URL(runtime.programmes, root), "utf8"));
for (const report of [profiles, weights, boundaries]) {
  if (report.cycle !== cycle || Object.keys(report.programmes).length !== data.length ||
      !data.every(row => report.programmes[row.jupas_code])) throw new Error("Verification inputs disagree. Rerun the suites.");
}
const f = n => n.toLocaleString("en-US");
const b = boundaries.summary;
const w = weights.summary;
const lines = [
  `# ${cycle} programme verification`, "",
  `The standard run tested ${f(profiles.profiles)} samples (${f(profiles.distinctProfiles)} distinct profiles) across ${data.length} programmes. Each of the ${f(profiles.pairs)} pairs ran in both input orders.`, "",
  `- Programme codes with an order-dependent score or eligibility result — ${Object.values(profiles.programmes).filter(row => row.differences).length}`,
  `- Codes missing a passing or failing example — ${profiles.gaps.length}`,
  `- Systematic checks — ${f(b.systematicCases)} cases covering ${b.patterns} eligibility routes, ${b.failed} failures and ${b.unresolved} unresolved programmes`,
  `- Source checks — ${b.independentCases} examples across ${b.independentlyChecked} programmes`,
  `- Observed weights — ${f(w.reached)} of ${f(w.total)} fixed entries and ${w.observedPools} of ${w.pools} best-of pools`, "",
  "These checks measure consistency and which rules ran. The source checks cover selected examples only. Eligibility thresholds use one valid elective pair for each route.", "",
  "## Items to review", "",
];
const format = items => items.length ? `${items.filter(v => v.observed).length}/${items.length}` : "—";
const table = [];
for (const code of Object.keys(profiles.programmes).sort()) {
  const p = profiles.programmes[code];
  const r = boundaries.programmes[code];
  const { weights: fixed, pools } = weights.programmes[code];
  if (r.sourceReview) lines.push(`- **${code}** ${r.sourceReview.unresolved}`);
  for (const reason of new Set(Object.values(fixed).map(v => v.reason).filter(Boolean))) {
    const names = Object.keys(fixed).filter(key => fixed[key].reason === reason);
    lines.push(`- **${code}** — ${reason} (${names.join(", ")})`);
  }
  table.push(`| ${code} | ${f(p.eligible)} | ${f(p.ineligible)} | ${f(p.bonus)} | ${f(p.retake)} | ${format(Object.values(fixed))} | ${format(pools)} | ${r.independent.length} | ${p.differences} |`);
}
lines.push("", "## Programme results", "",
  "Bonus includes positive partial replacements. Retake counts results with a recorded deduction. A dash means no such weight or pool is listed. Source cases are additional hand-written checks.", "",
  "| Programme | Eligible | Ineligible | Bonus | Retake | Fixed weights | Pools | Source cases | Order differences |",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|", ...table, "");
writeFileSync(new URL("coverage.md", dir), lines.join("\n"));
console.log("Wrote build/verification/coverage.md");
if (!profiles.pass || b.failed || b.unresolved) process.exitCode = 1;
