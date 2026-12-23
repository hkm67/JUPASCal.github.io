// node --test scripts/test_student_profiles.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cycle, runtime } from "./utils/runtime_data.mjs";

const cli = fileURLToPath(new URL("audit_student_profiles.mjs", import.meta.url));
const data = JSON.parse(readFileSync(new URL("../" + runtime.programmes, import.meta.url), "utf8"));

function audit(count, seed, ...options) {
  const work = mkdtempSync(join(tmpdir(), "jupas-profiles-"));
  try {
    const path = join(work, "report.json");
    execFileSync(process.execPath, [cli, String(count), String(seed), ...options, "--report", path]);
    const report = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(report.seed, seed);
    assert.equal(report.count, count);
    assert.equal(report.differences, 0);
    assert.equal(Object.keys(report.programmes).length, data.length);
    for (const { jupas_code } of data) {
      const row = report.programmes[jupas_code];
      assert.equal(row.eligible + row.ineligible, count, jupas_code);
      for (const n of Object.values(row)) assert.ok(Number.isInteger(n) && n >= 0 && n <= count);
    }
    return report;
  } finally {
    rmSync(work, { recursive: true });
  }
}

test("seed 0 reproduces the fixed and random profile sequence for the selected cycle", () => {
  const { groups, programmes } = audit(20, 0);
  assert.deepEqual(groups, { legacy: 20 });
  if (cycle === "2027") {
    assert.equal(programmes.JS5101.eligible, 9);
    assert.equal(programmes.JS5101.bonus, 9);
    assert.equal(programmes.JS6107.retake, 0);
    assert.equal(programmes.JS6456.retake, 2);
  } else {
    assert.equal(programmes.JS5101.eligible, 13);
    // Six with a full base and four with reserved science positions.
    assert.equal(programmes.JS5101.bonus, 10);
    assert.equal(programmes.JS6107.retake, 2);
  }
});

test("stratified coverage is reproducible and counts each profile once", () => {
  const report = audit(20, 17, "--check-order", "--stratified");
  assert.deepEqual(report.groups, { random: 6, threshold: 4, high: 3, ties: 3, retake: 2, unusual: 2 });
  assert.ok(report.programmes.JS4502.eligible >= 1);
  assert.ok(report.programmes.JS4502.ineligible > 0);
  assert.ok(report.programmes.JS4502.retake >= 2);
  assert.ok(report.programmes.JS5101.bonus > 0);
  assert.deepEqual(report, audit(20, 17, "--stratified"));
});
