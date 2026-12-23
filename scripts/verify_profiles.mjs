// Reproducible batches. Each seed is an independent run of the production scorer.
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { auditFingerprint } from "./utils/scoring_inputs.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const presets = {
  quick: [1, 1000],
  standard: [10, 5000],
  release: [20, 20000],
};
const seeds = [20261222, 17, 20261223, 8317, 9923, 38101, 50377, 71011, 99371, 114013,
  271828, 314159, 481516, 8675309, 230917, 991211, 711317, 215773, 91373, 171053];
const read = path => JSON.parse(readFileSync(path, "utf8"));

function addCounts(target, values) {
  for (const [key, n] of Object.entries(values)) {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Invalid ${key} count ${n}`);
    target[key] = (target[key] ?? 0) + n;
  }
}

export function aggregate(reports, codes, expectedSeeds, count) {
  if (!codes.length || new Set(codes).size !== codes.length || !reports.length ||
      reports.length !== expectedSeeds.length || new Set(expectedSeeds).size !== reports.length)
    throw new Error("Empty, duplicate or incomplete audit inputs");
  const programmes = Object.fromEntries(codes.map(code => [code, {}]));
  const groups = {};
  const all = new Set();
  const ids = {};
  let differences = 0;
  for (const [index, report] of reports.entries()) {
    if (report.seed !== expectedSeeds[index] || report.count !== count ||
        Object.keys(report.programmes).length !== codes.length ||
        Object.values(report.groups).reduce((sum, n) => sum + n, 0) !== count ||
        !Number.isSafeInteger(report.differences) || report.differences < 0)
      throw new Error(`Invalid or incomplete audit for seed ${expectedSeeds[index]}`);
    differences += report.differences;
    addCounts(groups, report.groups);
    for (const [group, total] of Object.entries(report.groups)) {
      const keys = report.profileIds[group];
      if (!Array.isArray(keys) || keys.length !== total) throw new Error("Profile count mismatch");
      const unique = ids[group] ??= new Set();
      for (const key of keys) {
        unique.add(key);
        all.add(key);
      }
    }
    for (const code of codes) {
      const row = report.programmes[code];
      if (!row || row.eligible + row.ineligible !== count) throw new Error(`${code} missing results for seed ${report.seed}`);
      addCounts(programmes[code], row);
    }
  }
  const profiles = count * reports.length;
  const gaps = codes.filter(code => !programmes[code].eligible || !programmes[code].ineligible);
  const distinctByGroup = Object.fromEntries(Object.entries(ids).map(([g, values]) => [g, values.size]));
  return { cycle, seeds: expectedSeeds, profiles, distinctProfiles: all.size, distinctByGroup, pairs: profiles * codes.length, groups, differences, gaps, programmes };
}

async function main() {
  const [suite = "standard", ...extra] = process.argv.slice(2);
  if (!Object.hasOwn(presets, suite) || extra.length) throw new Error("Expected quick, standard or release");
  const [size, count] = presets[suite];
  const concurrency = Number(process.env.JUPAS_WORKERS ?? Math.min(8, availableParallelism()));
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error("JUPAS_WORKERS must be a positive integer");
  const codes = read(resolve(root, runtime.programmes)).map(p => p.jupas_code);
  const fingerprint = auditFingerprint(cycle, "profiles");
  const version = readFileSync(resolve(root, runtime.version), "utf8").trim();
  const dir = resolve(root, verificationDir, suite);
  mkdirSync(dir, { recursive: true });
  const run = mkdtempSync(join(dir, "run-"));
  const batch = seeds.slice(0, size);
  const reports = [];
  const failed = [];
  let cursor = 0;
  async function worker() {
    while (cursor < batch.length) {
      const index = cursor++;
      const seed = batch[index];
      const path = join(run, seed + ".json");
      const status = await new Promise((resolveRun, reject) => {
        const child = spawn(process.execPath, ["scripts/audit_student_profiles.mjs", String(count),
          String(seed), "--stratified", "--check-order", "--report", path], { cwd: root, stdio: "inherit" });
        child.once("error", reject);
        child.once("close", resolveRun);
      });
      if (status !== 0) failed.push(seed);
      try { reports[index] = read(path); }
      catch (error) { throw new Error(`Seed ${seed} failed to write a usable report in ${run}`, { cause: error }); }
    }
  }
  console.log(`${suite}: ${size} seeds × ${count} profiles × ${codes.length} programmes. Reports in ${run}`);
  await Promise.all(Array.from({ length: Math.min(size, concurrency) }, worker));
  if (reports.some(r => r.version !== version || r.cycle !== cycle || r.fingerprint !== fingerprint) ||
      auditFingerprint(cycle, "profiles") !== fingerprint ||
      readFileSync(resolve(root, runtime.version), "utf8").trim() !== version) {
    throw new Error("The dataset, scorer or test inputs changed during verification. Rerun the suite.");
  }
  const summary = aggregate(reports, codes, batch, count);
  const pass = !failed.length && !summary.differences && !summary.gaps.length;
  const output = join(dir, "summary.json");
  const temp = join(run, "summary.tmp");
  writeFileSync(temp, JSON.stringify({ suite, version, fingerprint, pass, failed, ...summary }, null, 2) + "\n");
  renameSync(temp, output);
  console.log(`${pass ? "PASS" : "FAIL"} ${summary.pairs} pairs, ${summary.differences} order differences, ${summary.gaps.length} eligibility gaps`);
  console.log(output);
  if (!pass) {
    console.error("Failed seeds", failed, "Missing eligibility outcomes", summary.gaps);
    process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
