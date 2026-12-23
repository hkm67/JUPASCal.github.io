import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const programmes = JSON.parse(readFileSync(new URL("data/processed/JUPAS_2027_Unified_Data.json", root), "utf8"));
const result = await build({
  stdin: {
    contents: 'export * from "./selectionNotesI18n"; export { translateSelectionText } from "./selection"; export { localizeAdmissionNote } from "./requirementI18n";',
    resolveDir: fileURLToPath(new URL("src/lib/", root)),
  },
  bundle: true, platform: "node", format: "esm", write: false,
  define: { __ADMISSION_CYCLE__: JSON.stringify("2027") },
});
const { localizeSelectionNote, localizeSelectionText, translateSelectionText, localizeAdmissionNote } = await import(
  "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);

const notes = new Set(programmes.flatMap(p => p.selection_notes));
const caveats = new Set(programmes.flatMap(p => [...p.review_flags, p.benchmark_note].filter(Boolean)));
test(`all ${caveats.size} distinct formula and comparison caveats are bilingual`, () => {
  assert.ok(caveats.size > 0);
  for (const note of caveats) {
    assert.equal(localizeAdmissionNote(note, "en"), note);
    const zh = localizeAdmissionNote(note, "zh");
    assert.match(zh, /\p{Script=Han}/u, note);
    const numeric = zh.replaceAll("最佳五科", "最佳5科");
    for (const number of note.match(/\d+(?:\.\d+)?/g) ?? []) assert.ok(numeric.includes(number), note);
  }
  assert.equal(localizeAdmissionNote("Updated reference score", "zh"), "Updated reference score");
});
const fields = ["before", "after", "date", "when", "format"];
const details = new Set(programmes.flatMap(p => p.non_academic.flatMap(
  item => fields.map(field => item[field]).filter(Boolean)
)));

test(`all ${notes.size} distinct 2027 selection notes have Chinese text and keep the original English`, () => {
  assert.equal(programmes.length, 432);
  assert.ok(notes.size > 0);
  for (const note of notes) {
    assert.equal(localizeSelectionNote(note, "en"), note);
    assert.match(localizeSelectionNote(note, "zh"), /\p{Script=Han}/u, note);
  }
});

test(`all ${details.size} dates, formats and instructions are covered, retaining shared translations`, () => {
  assert.ok(details.size > 0);
  for (const text of details) {
    assert.equal(localizeSelectionText(text, "en"), text);
    const zh = localizeSelectionText(text, "zh");
    assert.match(zh, /\p{Script=Han}/u, text);
    assert.doesNotMatch(zh, /\b(before|after) results\b/i);
    const shared = translateSelectionText(text, "zh");
    if (shared !== text) assert.equal(zh, shared, text);
  }
});

test("combined schedules retain both phases and the actual dates", () => {
  const item = programmes.find(p => p.jupas_code === "JS6250").non_academic.find(i => i.type === "interview");
  assert.equal(localizeSelectionText(item.when, "zh"), "6月7至8日或6月10至11日（放榜前） · 7月21至22日（放榜後）");
  assert.equal(localizeSelectionText("Mid-June 2027 unless exempt", "zh"), "2027年6月中旬（獲豁免者除外）");
});

test("dates, durations and submission limits keep their original months and numbers", () => {
  const months = ["January", "Feb", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  for (const [items, localize] of [[notes, localizeSelectionNote], [details, localizeSelectionText]]) {
    for (const text of items) {
      const zh = localize(text, "zh");
      const monthNumbers = months.flatMap((month, i) => text.includes(month) ? [i + 1] : []);
      assert.deepEqual(new Set([...zh.matchAll(/(\d+)月/g)].map(m => Number(m[1]))), new Set(monthNumbers), text);
      const numbers = new Set(zh.match(/\d+/g));
      for (const digits of text.match(/\d+/g) ?? []) assert.ok(numbers.has(digits), text);
    }
  }
});

test("unreviewed wording is preserved in full, including changed dates in a combined notice", () => {
  for (const text of ["New requirement", "June (before results) · Revised session (after results)"]) {
    assert.equal(localizeSelectionNote(text, "zh"), text);
    assert.equal(localizeSelectionText(text, "zh"), text);
  }
  assert.equal(localizeSelectionText(null, "zh"), "");
  assert.equal(localizeSelectionText(undefined, "en"), "");
});
