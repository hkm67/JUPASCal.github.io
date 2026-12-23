// Run with node --test scripts/test_jupas_requirements.mjs.
// Exercise the source parser in isolation, without loading the generated
// programme data or calling the calculator.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coreVariants, profiles, sourceRule } from "./audit_jupas_requirements.mjs";
import { cycle } from "./utils/runtime_data.mjs";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
const records = cycle === "2026"
  ? Object.fromEntries(read("data/raw/jupas_programme_details_2026.json").map(row => [row.jupas_code, row]))
  : read("Reference(2027)/JUPAS/details_2027.json");
const registry = read("data/raw/subjects.canonical.json");
const { module_1: m1, module_2: m2 } = registry.math_extended;
const jp = [registry.category_c.find(s => s.startsWith("Japanese:")), "N1"];
const bio = ["Biology", 3], chem = ["Chemistry", 3], history = ["History", 3];

test("the programme core table overrides the university baseline and keeps distinct alternative routes", () => {
  const example = { History: "5", Physics: "5" };
  assert.equal(coreVariants(records.JS7225, example)[0].maths, 3);
  assert.equal(coreVariants(records.JS7101, example)[0].maths, 2);
  assert.equal(coreVariants(records.JS4468, example)[0].maths, 5);
  if (cycle === "2027") assert.equal(coreVariants(records.JS6133, example)[0].english, 4);
  assert.deepEqual(coreVariants(records.JS1202).map(r => r.maths), [2, 3]);
  assert.deepEqual(coreVariants(records.JS4238).map(r => r.maths), [5, 5, 3, 5, 3]);
  assert.deepEqual(coreVariants(records.JS8507).map(r => Object.keys(r.electives).length), [1, 2, 3]);
  const copy = structuredClone(records.JS7225);
  copy.requirements.programme_core.find(r => r.subject.startsWith("MATHEMATICS")).min_level = "2";
  assert.throws(() => coreVariants(copy, example), /misaligned core table/);
});

test("all compatible academic pairs use all 64 grade combinations", () => {
  const pairs = new Map();
  const cases = profiles();
  for (const { results, grades } of cases) {
    if (results.length !== 2 || results.some(([subject]) => subject === jp[0])) continue;
    const subjects = results.map(([s]) => s);
    assert.ok(!subjects.every(s => [m1, m2].includes(s)));
    assert.ok(!subjects.every(s => s.startsWith("Technology and Living (")));
    const key = subjects.join("|");
    if (!pairs.has(key)) pairs.set(key, new Set());
    pairs.get(key).add(subjects.map(s => grades[s]).join("/"));
  }
  assert.equal(pairs.size, 229);
  for (const combinations of pairs.values()) {
    assert.equal(combinations.size, 64);
    for (const label of ["U/U", "1/2", "5**/5*", "5*/5**"]) assert.ok(combinations.has(label));
  }
  assert.equal(cases.filter(c => c.results.length < 2).length, 178);
});

function check(code, expected, ...subjects) {
  const accepts = sourceRule(records[code]);
  assert.equal(accepts(subjects), expected, code + " " + JSON.stringify(subjects));
  assert.equal(accepts([...subjects].reverse()), expected, code + " reversed");
}

test("JUPAS group boundaries distinguish two named choices from a named choice plus ANY", () => {
  check("JS1200", true, bio, [m1, 3]);
  check("JS1200", false, bio, history);
  check("JS1202", true, chem, history); // compulsory Maths at 5
  check("JS1202", false, bio, history);
  check("JS2410", false, ["Music", 5], history);
  check("JS2410", true, bio, [m2, 3]);
  check("JS2410", false, bio, jp);
  check("JS7101", false, history); // Two of ANY 2
  check("JS7101", true, history, bio);
});

test("routes respect distinct subjects, grade thresholds and explicit alternatives", () => {
  check("JS4501", true, chem, history);
  check("JS4501", false, chem, [m1, 5]);
  check("JS4502", true, bio, history); // before separate total score gate
  check("JS6688", true, bio, chem);
  check("JS6688", true, bio, [m1, 3]);
  check("JS6688", false, bio, history);
  if (cycle === "2027") {
    check("JS6365", false, chem);
    check("JS6365", true, chem, jp);
  } else {
    assert.equal(records.JS6365, undefined);
    check("JS6602", true, ["Technology and Living (Fashion, Clothing and Textiles)", 4], history);
    check("JS6602", false, ["Technology and Living (Fashion, Clothing and Textiles)", 3], history);
  }
  check("JS5711", true, ["Design and Applied Technology", 3], history);
  check("JS5711", false, ["Design and Applied Technology", 2], history);
});

test("an ordinary Category A elective is required alongside a module or language", () => {
  for (const code of ["JS4408", "JS6004", cycle === "2026" ? "JS2020" : "JS2025"]) {
    for (const module of [m1, m2]) {
      check(code, true, [module, 3], history);
      check(code, true, bio, jp);
      check(code, false, [module, 5], jp);
    }
  }
});

test("programme notes restrict language credits independently of M1/M2", () => {
  for (const code of ["JS3337", "JS3648", "JS4550", "JS4601"]) {
    check(code, true, bio, [m1, 3]);
    check(code, false, bio, jp);
  }
  check("JS4648", true, ["Biology", 4], [m2, 3]);
  check("JS4648", true, bio, [m2, 4]);
  check("JS4648", false, bio, [m2, 3]);
  check("JS4648", false, ["Biology", 4], jp);
  check("JS5411", true, [m1, 4], jp);
  check("JS2620", false, bio, jp);
  check("JS1051", true, bio, jp);
});

test("single-elective controls include EdUHK and distinct SSSDP policies", () => {
  check("JS8507", false);
  check("JS8507", true, ["History", 2]);
  check("JSSH01", true, jp);
  check("JSSH01", false, [m2, 3]);
  check("JSST02", false, jp);
  check("JSST02", true, [m1, 2]);
  check("JSSA01", false, [m1, 2]);
  check("JSSU40", false, jp);
  check("JSSU40", true, [m2, 2], jp);
});

test("reject unrecognised headings and disagreement between rows and raw text", () => {
  const record = records.JS1200;
  const req = record.requirements;
  const parse = changes => sourceRule({ ...record, requirements: { ...req, ...changes } });
  assert.throws(() => parse({ raw_text: req.raw_text.replace("Two of", "Three of") }), /unknown heading/);
  assert.throws(() => parse({ programme_electives: req.programme_electives.slice(0, -1) }), /unparsed end/);
  assert.throws(() => parse({ raw_text: req.raw_text.replace("BIOLOGY", "MUSIC") }), /missing source row/);
});
