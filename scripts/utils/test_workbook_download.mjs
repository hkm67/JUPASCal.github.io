import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepareWorkbook, verifiedWorkbook, workbookName, workbookReceipt } from "./workbook_2027.mjs";

test("a clean site build can use only a matching workbook and receipt", t => {
  const dir = mkdtempSync(join(tmpdir(), "jupas-download-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const local = join(dir, "build"), clean = join(dir, "downloads");
  mkdirSync(local);
  const bytes = Buffer.from("local workbook fixture");
  const receipt = workbookReceipt(bytes);
  const stamp = value => writeFileSync(join(local, "verified.json"), JSON.stringify(value));
  const file = join(local, workbookName);
  writeFileSync(file, bytes);
  assert.equal(verifiedWorkbook([local, clean]), null);
  assert.throws(() => prepareWorkbook(local, clean), /stale local/);
  stamp(receipt);
  assert.deepEqual(prepareWorkbook(local, clean), receipt);
  assert.deepEqual(verifiedWorkbook([clean]), bytes);
  assert.deepEqual(readFileSync(join(clean, workbookName)), bytes);
  for (const key of ["version", "fingerprint", "sha256"]) {
    stamp({ ...receipt, [key]: "outdated" });
    assert.equal(verifiedWorkbook([local]), null);
    assert.deepEqual(verifiedWorkbook([local, clean]), bytes);
    assert.throws(() => prepareWorkbook(local, clean), /stale local/);
  }
  stamp(receipt);
  writeFileSync(file, "modified after testing");
  assert.equal(verifiedWorkbook([local]), null);
  writeFileSync(join(clean, "verified.json"), "{");
  assert.equal(verifiedWorkbook([local, clean]), null);
});
