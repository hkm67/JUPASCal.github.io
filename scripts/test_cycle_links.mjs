// Exercise real v2 links across a 2026 -> 2027 upgrade. No DOM storage needed.
import { build } from "esbuild";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
async function links(cycle) {
  const result = await build({
    stdin: { contents: 'export * from "./hashState"; export * from "./subjects"; export { categoryCLevelOptions } from "./categoryC";',
      resolveDir: fileURLToPath(new URL("src/lib/", root)) },
    bundle: true, platform: "node", format: "esm", write: false,
    define: { __ADMISSION_CYCLE__: JSON.stringify(cycle) },
  });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
}
const old = await links("2026"), current = await links("2027");
globalThis.window = { location: { hash: "", origin: "https://example.test", pathname: "/", search: "" } };
function open(hash, app = current) {
  window.location.hash = "#" + hash.split("#").pop();
  return app.readHashState();
}
const sparse = ["JS2020", null, "JSSU40", "JS4502"];
const grades = { "Chinese Language": "4", "English Language": "3", "Mathematics (Compulsory Part)": "5",
  "Citizenship and Social Development": "A", Biology: "4", [old.M2_SUBJECT]: "5*",
  [old.CAT_C_SUBJECTS[2]]: "N1", "Health Care Practice": "Attained with Distinction (I)" };
const retaken = ["Health Care Practice", old.M2_SUBJECT];
test("legacy links keep grades, retakes, retired programmes and order", async () => {
  const url = await old.buildShareUrl(grades, sparse, false, "陳同學", "advisor", retaken);
  // Generated with the synthetic profile above by upstream edbcf74. A
  // fixture catches a format change even if both local encoders change.
  const published = readFileSync(new URL("./fixtures/2026-advisor-link.txt", import.meta.url), "utf8").trim();
  const plan = open(published);
  assert.deepEqual(open(url), plan);
  assert.equal(plan.admissionCycle, 2026);
  assert.equal(plan.name, "陳同學");
  assert.equal(plan.sharing, true);
  assert.deepEqual(plan.pickedCodes, sparse);
  assert.deepEqual(plan.retakenSubjects, retaken);
  assert.equal(plan.grades["cat-b:subject"], "Health Care Practice");
  assert.equal(plan.grades["cat-c:subject"], old.CAT_C_SUBJECTS[2]);
  for (const [s, g] of Object.entries(grades)) assert.equal(plan.grades[s], g);
  assert.equal(old.CAT_B_SUBJECTS.length, 57);
  assert.equal(current.CAT_B_SUBJECTS.includes("Film and Video Studies"), true);
  assert.equal(current.CAT_B_SUBJECTS.includes("KOL Marketing and Generative AI"), false);
});
for (const app of [old, current]) {
  test(`2027 reads every ${app.cycle} subject and grade from a link without changing the result`, () => {
    const subjects = [...app.CORE_SUBJECTS, ...app.CAT_A_SUBJECTS, app.M1_SUBJECT, app.M2_SUBJECT,
      ...app.CAT_B_SUBJECTS, ...app.CAT_C_SUBJECTS];
    if (app === current) subjects.push(app.LS_SUBJECT);
    let tested = 0;
    for (const subject of subjects) {
      const levels = app.CAT_B_SUBJECTS.includes(subject) ? app.APL_GRADES
        : app.CAT_C_SUBJECTS.includes(subject) ? app.categoryCLevelOptions(subject)
        : subject === app.CSD_SUBJECT ? app.CSD_GRADES : app.DSE_GRADES;
      for (const grade of levels.filter(Boolean)) {
        const link = app.encodeProfileHash({ [subject]: grade }, [], "Student");
        const plan = open(link);
        assert.equal(plan.admissionCycle, app.cycle);
        assert.equal(plan.grades[subject], grade, subject + " " + grade);
        assert.deepEqual(current.sanitizeGrades(plan.grades), plan.grades);
        tested++;
      }
    }
    assert.equal(tested, app === current ? 697 : 493);
  });
}
test("older core results survive sharing without using an elective slot", async () => {
  const ls = current.LS_SUBJECT, csd = current.CSD_SUBJECT;
  for (const grade of [undefined, "A", "U"]) {
    const profile = { [ls]: "5*", Biology: "3", History: "3" };
    if (grade) profile[csd] = grade;
    const link = await current.buildShareUrl(profile, sparse, true, "Lee", "advisor", [ls]);
    const plan = open(link);
    assert.equal(plan.grades[ls], "5*");
    assert.equal(plan.grades[csd], grade);
    assert.equal(plan.grades["elective-1:subject"], "Biology");
    assert.equal(plan.grades["elective-2:subject"], "History");
    assert.deepEqual(plan.retakenSubjects, [ls]);
    assert.equal(open(link, old).grades[ls], undefined);
  }
  assert.deepEqual(current.sanitizeGrades({ [csd]: "5**", [ls]: "A" }), {});
});
test("older language grades upgrade to exact levels without changing Urdu A–E", () => {
  const [fr, , jp, kr, , urdu] = current.CAT_C_SUBJECTS;
  for (const [subject, grade, exact] of [[fr, "C", "B2"], [jp, "A", "N1"], [kr, "D", "Grade 3"],
    ...[..."ABCDE"].map(g => [urdu, g, g])]) {
    const link = old.encodeProfileHash({ [subject]: grade }, [], "Student");
    assert.equal(open(link).grades[subject], exact);
  }
  assert.deepEqual(current.sanitizeGrades({ [fr]: "N1", [jp]: "B2", [kr]: "C1", Biology: "A" }), {});
});
test("four distinct languages survive a link with their corresponding results and retakes", async () => {
  const languages = current.CAT_C_SUBJECTS.slice(0, 4);
  const entries = languages.map((s, index) => [s, ["C2", "C1", "N1", "Grade 6"][index]]);
  const grades = Object.fromEntries(entries);
  const plan = open(await current.buildShareUrl(grades, sparse, true, "Lee", "advisor", languages));
  for (const [i, [s, grade]] of entries.entries()) {
    assert.equal(plan.grades[current.LANGUAGE_SLOTS[i] + ":subject"], s);
    assert.equal(plan.grades[s], grade);
  }
  assert.deepEqual(plan.retakenSubjects, languages);
  assert.deepEqual(current.sanitizeGrades(plan.grades), plan.grades);
});
test("two Applied Learning subjects and long retake records survive a share", async () => {
  const first = "Applied Learning (Vocational English) - English for Service Professionals";
  const second = "Applied Learning (Vocational English) - English for Business Services";
  const g = { ...Object.fromEntries(current.CORE_SUBJECTS.slice(0, 3).map(s => [s, "3"])),
    "Technology and Living (Fashion, Clothing and Textiles)": "5*",
    [current.M2_SUBJECT]: "5", [current.CAT_C_SUBJECTS[0]]: "B2",
    [first]: "Attained with Distinction (I)", [second]: "Attained with Distinction (II)" };
  assert.ok(Object.keys(g).join("").length > 255);
  const url = await current.buildShareUrl(g, sparse, false, "Test", "social", Object.keys(g));
  const plan = open(url);
  assert.deepEqual(plan.retakenSubjects, Object.keys(g));
  assert.equal(plan.mode, "social");
  assert.equal(plan.showScores, false);
  assert.equal(plan.grades["cat-b:subject"], first);
  assert.equal(plan.grades["cat-b-2:subject"], second);
  assert.equal(plan.grades["cat-c:subject"], current.CAT_C_SUBJECTS[0]);
  assert.equal(plan.grades["elective-1:subject"], "Technology and Living (Fashion, Clothing and Textiles)");
  assert.deepEqual(open(url, old).pickedCodes, sparse);
  const saved = current.sanitizeGrades({ ...plan.grades, "m12:module": current.M2_SUBJECT });
  assert.equal(saved["m12:module"], current.M2_SUBJECT);
  assert.deepEqual(current.sanitizeGrades(saved), saved);
});
