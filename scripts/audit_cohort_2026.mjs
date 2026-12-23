// Reconcile 2026 entry scoring with 2026 scores used as next year's historical
// benchmarks. Eligibility and current-year minima need not carry forward.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { cohort2026Fingerprint } from "./utils/scoring_inputs.mjs";

const root = new URL("../", import.meta.url);
const fingerprint = cohort2026Fingerprint();
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
async function load(year) {
  const rows = read("data/processed/JUPAS_" + year + "_Unified_Data.json");
  const { outputFiles } = await build({
    stdin: {
      contents: 'export * from "./subjects"; export * from "./calculator"; export { categoryCLevelOptions } from "./categoryC";',
      resolveDir: fileURLToPath(new URL("src/lib/", root)),
    },
    bundle: true, write: false, platform: "node", format: "esm",
    define: { __ADMISSION_CYCLE__: JSON.stringify(String(year)), __PROGRAMME_COUNT__: String(rows.length) },
  });
  const api = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  return { ...api, rows: new Map(rows.map(p => [p.jupas_code, p])) };
}
const earlier = await load(2026), later = await load(2027);
const pairs = [...later.rows.values()].filter(p => p.scoring_basis_year === 2026 && earlier.rows.has(p.jupas_code))
  .map(p => [earlier.rows.get(p.jupas_code), p]);
assert.equal(pairs.length, 353);
const { CAT_A_SUBJECTS, CAT_B_SUBJECTS, CAT_C_SUBJECTS, CORE_SUBJECTS, M1_SUBJECT, M2_SUBJECT } = earlier;
const [chi, eng, math, csd] = CORE_SUBJECTS;
const ordinary = CAT_A_SUBJECTS.filter(s => !s.includes(" Science:") && s !== "Integrated Science");
const sharedApL = CAT_B_SUBJECTS.filter(s => later.CAT_B_SUBJECTS.includes(s));
assert.equal(ordinary.length, 20);
assert.equal(sharedApL.length, 57);
let seed = 20261223;
function pick(items) {
  seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
  return items[Math.floor(seed / 2 ** 32 * items.length)];
}
const level = () => pick(["3", "4", "5", "5*", "5**"]);
function* profiles() {
  // Start with a high-scoring profile, then deliberately vary combinations.
  yield { [chi]: "5**", [eng]: "5**", [math]: "5**", [csd]: "A", [M2_SUBJECT]: "5**",
    Biology: "5**", Chemistry: "5**", Physics: "5**", Economics: "5**" };
  for (let n = 0; n < 600; n++) {
    const g = { [chi]: level(), [eng]: level(), [math]: level(), [csd]: "A" };
    if (n % 3) g[pick([M1_SUBJECT, M2_SUBJECT])] = level();
    if (n % 5 < 2) {
      const language = pick(CAT_C_SUBJECTS);
      g[language] = pick(earlier.categoryCLevelOptions(language));
    }
    if (n % 4 === 0) g[sharedApL[n / 4 % sharedApL.length]] = pick(["Attained", "Attained with Distinction (I)", "Attained with Distinction (II)"]);
    const count = 3 + (n % 2) - Number(n % 5 < 2) - Number(n % 4 === 0);
    let options = ordinary;
    for (let j = 0; j < count; j++) {
      const s = pick(options);
      g[s] = level();
      options = options.filter(x => x !== s && !(s.startsWith("Technology and Living") && x.startsWith("Technology and Living")));
    }
    yield g;
  }
}
// The 2027 comparison uses the published 2026 TWC score table (Category A).
// The entry calculator also accepts ApL. For JS6884 HKU's calculator rounds
// the individual weighted contributions, while the old site keeps precision.
const programmes = {};
const templates = [...profiles()];
for (const grades of templates) {
  for (const [old, next] of pairs) {
    const code = old.jupas_code;
    if (!earlier.checkEligibility(grades, old.min_requirements_2026, old).eligible) continue;
    const a = earlier.calculateScore(grades, old, "2026");
    const b = later.calculateScore(grades, next, "2026");
    const row = programmes[code] ??= { checked: 0, rounded: 0, twc: 0 };
    row.checked++;
    if (a.totalScore === b.totalScore) continue;
    let expected = a.totalScore;
    if (/^JSST0[2-8]$/.test(code) && a.selected.some(s => sharedApL.includes(s.subject))) {
      assert.equal(next.apl_policy, "none");
      const academic = Object.fromEntries(Object.entries(grades).filter(([name]) => !sharedApL.includes(name)));
      expected = earlier.calculateScore(academic, old, "2026").totalScore;
      row.twc++;
    } else if (code === "JS6884") {
      const cents = a.selected.reduce((sum, item) => sum + Math.round(item.weightedScore * 100), 0);
      expected = cents / 100;
      row.rounded++;
    }
    assert.equal(b.totalScore, expected, `${code} ${JSON.stringify(grades)}. 2026 entry ${a.totalScore}, cohort ${b.totalScore}, expected ${expected}`);
  }
}
assert.equal(Object.keys(programmes).length, pairs.length);
const sum = key => Object.values(programmes).reduce((total, row) => total + row[key], 0);
const checked = sum("checked"), twc = sum("twc"), rounded = sum("rounded");
const summary = { checked, twc, rounded, profiles: templates.length, programmes: pairs.length };
assert.equal(cohort2026Fingerprint(), fingerprint, "Scoring inputs changed during the cohort comparison");
const folder = new URL("build/verification/", root);
mkdirSync(folder, { recursive: true });
const temp = new URL(`cohort-2026-${process.pid}.tmp`, folder);
writeFileSync(temp, JSON.stringify({ fingerprint, summary, programmes }) + "\n");
renameSync(temp, new URL("cohort-2026.json", folder));
console.log(`Reconciled ${checked.toLocaleString("en-US")} 2026 scores across ${pairs.length} programmes using ${templates.length} profiles.`);
console.log(`${checked - twc - rounded} exact matches, ${rounded} explained by HKU cent rounding, ${twc} by the TWC published subject basis.`);
