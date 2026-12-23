// node scripts/audit_threshold_classes.mjs
// --codes JS1202,JS4238,JS8507 runs a read-only subset. Only a successful
// full run writes a report. Set JUPAS_THRESHOLD_WORKERS to tune parallelism.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { cycle, runtime, verificationDir } from "./utils/runtime_data.mjs";
import { scoringFingerprint } from "./utils/scoring_inputs.mjs";

const rosterSize = cycle === "2026" ? 422 : 432;
const requirementKey = `min_requirements_${cycle}`;
const root = new URL("../", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");
const registry = JSON.parse(read("data/raw/subjects.canonical.json"));
const [chi, eng, maths, csd] = registry.core;
const { module_1: m1, module_2: m2, combined } = registry.math_extended;
const grades = ["U", "1", "2", "3", "4", "5", "5*", "5**"];
const academic = registry.category_a.filter(s => !/^(Combined Science:|Integrated Science$)/.test(s));
const technology = s => s.startsWith("Technology and Living (");
const subjects = [...academic, m1, m2];
const bySize = [0, 0, 0, 0, 0];
const choices = [];
function enumerate(taken = [], start = 0) {
  bySize[taken.length]++;
  choices.push(taken, [...taken, m1], [...taken, m2]);
  if (taken.length === 4) return;
  for (let i = start; i < academic.length; i++) {
    if (technology(academic[i]) && taken.some(technology)) continue;
    enumerate([...taken, academic[i]], i + 1);
  }
}
enumerate();
assert.equal(new Set(subjects).size, 22);
assert.deepEqual(bySize, [1, 20, 189, 1122, 4692]);

// Each route has up to three elective places. A bit in 'reachable' denotes
// one subset of filled places. For each incoming subject, retain every old
// assignment and add the assignments that fill ONE more available place.
// Always read the old set, so the same subject cannot fill two places.
const transition = Array.from({ length: 8 }, (_, places) =>
  Uint8Array.from({ length: 256 }, (_, reachable) => {
    let next = reachable;
    for (let filled = 0; filled < 8; filled++) {
      if (!(reachable & (1 << filled))) continue;
      for (const place of [1, 2, 4]) {
        if (places & place) next |= 1 << (filled | place);
      }
    }
    return next;
  }));
assert.equal(transition[7][1], 0b00010111);
assert.equal(transition[1][transition[3][1]], 0b00001111);

function routesFor(row) {
  const base = row[requirementKey];
  const patterns = [base, ...(base.alternatives ?? [])];
  assert.ok(patterns.length <= 4 && String(row.admission_year ?? 2026) === cycle);
  return patterns.map(({ alternatives, ...rule }, index) => {
    assert.ok(index === 0 || !alternatives);
    assert.ok(rule.chi && rule.eng && rule.elect1 && (!rule.csd || rule.csd === "A"));
    const minima = [rule.chi, rule.eng, rule.math].map(level => {
      if (level == null) return -1;
      // The archived CUHK JS4468 table appends a footnote to level 5.
      const rank = grades.indexOf(level.replace(/\^$/, ""));
      assert.ok(rank > 0, "Unknown core minimum " + level);
      return rank;
    });
    const pools = [rule.elect1, rule.elect2].filter(Boolean);
    const slots = [];
    for (const [i, pool] of pools.entries()) {
      assert.ok([1, 2, 3].includes(pool.count) && grades.indexOf(pool.grade) > 0);
      for (let j = 0; j < pool.count; j++) slots.push(1 << (2 * index + i));
    }
    assert.ok(slots.length <= 3);
    return { rule, pools, minima, slots, full: 1 << ((1 << slots.length) - 1) };
  });
}

function accepts(pool, subject, allowModule) {
  const module = subject === m1 || subject === m2;
  if (module && (!allowModule || pool.exclude_m1_m2)) return false;
  const names = pool.subjects;
  return names.includes(subject) || names.includes("Any") || names.includes("*") ||
    names.includes(module ? combined : "CategoryA");
}

// A subject's grade belongs to a class exactly when it satisfies the same
// pools across ALL routes. Verify each grade itself before taking the product
// of one representative per class. No production helper defines a class.
function classesFor(row, routes, engine, report) {
  const allowModule = (row.entry_allow_m1_m2 ?? row.allow_m1_m2) !== false;
  const policy = engine.entryPolicy(row);
  return new Map(subjects.map(subject => {
    const groups = new Map();
    for (const [rank, grade] of grades.entries()) {
      let mask = 0;
      for (const [i, route] of routes.entries()) {
        for (const [j, pool] of route.pools.entries()) {
          const expected = accepts(pool, subject, allowModule) && rank >= grades.indexOf(pool.grade);
          const actual = engine.electiveCanTake(pool, subject, grade, policy);
          assert.equal(actual, expected, [row.jupas_code, i, j, subject, grade].join(" "));
          if (expected) mask |= 1 << (2 * i + j);
          report.gradeChecks++;
        }
      }
      // Last failing grade, then the first grade meeting each new minimum.
      if (!mask || !groups.has(mask)) groups.set(mask, grade);
    }
    const states = Array.from(groups, ([mask, grade]) => ({
      grade, places: routes.map(({ slots }) => slots.reduce(
        (bits, pool, i) => mask & pool ? bits | (1 << i) : bits, 0)),
    }));
    return [subject, states];
  }));
}

// Supply a legal set of high-scoring electives when checking the cores of
// one isolated route. Otherwise another route could hide a core error.
function witness(route, i, classes) {
  const found = choices.find(set => set.length === route.slots.length &&
    (set.reduce((state, s) => transition[classes.get(s).at(-1).places[i]][state], 1) & route.full));
  assert.ok(found, "No current academic witness for " + JSON.stringify(route.rule));
  return Object.fromEntries(found.map(s => [s, "5**"]));
}

function coreClasses(row, routes, classes, engine, report) {
  const witnesses = routes.map((route, i) => witness(route, i, classes));
  const representatives = new Map();
  const ranks = [-1, ...grades.keys()]; // -1 means the subject was omitted.
  for (const c of ranks) for (const e of ranks) for (const m of ranks) {
    // JS8507 allows routes with neither Maths nor CSD, and routes with
    // either one. Exercise both missing CSD and U in the joint checks.
    for (const citizenship of m < 0 ? [null, "U", "A"] : ["U", null, "A"]) {
      const core = {};
      if (c >= 0) core[chi] = grades[c];
      if (e >= 0) core[eng] = grades[e];
      if (m >= 0) core[maths] = grades[m];
      if (citizenship) core[csd] = citizenship;
      let mask = 0;
      for (const [i, { rule, minima }] of routes.entries()) {
        const active = c >= minima[0] && e >= minima[1] && m >= minima[2] && (!rule.csd || citizenship === "A");
        const input = Object.assign({}, core, witnesses[i]);
        const actual = engine.checkEligibility(input, rule, row).eligible;
        if (active !== actual) throw new Error(JSON.stringify({ code: row.jupas_code, i, input, active, actual }));
        if (active) mask |= 1 << i;
        report.coreChecks++;
      }
      if (!representatives.has(mask)) representatives.set(mask, core);
    }
  }
  const masks = [...representatives.keys()].sort((a, b) => a - b);
  // JS1202 lists the Maths-2 alternative first in the 2027 data.
  const expected = { JS1202: cycle === "2026" ? [0, 2, 3] : [0, 1, 3],
    JS4238: [0, 2, 3], JS8507: [0, 8, 10, 12, 15] };
  if (expected[row.jupas_code]) assert.deepEqual(masks, expected[row.jupas_code]);
  if (row.jupas_code === "JS8507") {
    assert.ok(!Object.hasOwn(representatives.get(8), csd));
    assert.equal(representatives.get(10)[csd], "U");
  }
  report.coreClasses = masks.length;
  report.coreRepresentatives = Object.fromEntries(representatives);
  return [...representatives];
}

function audit(row, engine) {
  const routes = routesFor(row);
  const report = { routes: routes.length, gradeChecks: 0, coreChecks: 0, coreClasses: 0,
    programmeSets: 0, electiveClasses: 0, eligibilityChecks: 0, eligible: 0, ineligible: 0 };
  const classes = classesFor(row, routes, engine, report);
  const cores = coreClasses(row, routes, classes, engine, report);
  const states = Array.from({ length: 6 }, () => new Uint8Array(routes.length));
  states[0].fill(1); // only the empty set of places is filled
  const { checkEligibility } = engine;
  function test(set, inputs, depth) {
    const state = states[depth];
    if (depth < set.length) {
      const subject = set[depth];
      const next = states[depth + 1];
      for (const option of classes.get(subject)) {
        for (let i = 0; i < routes.length; i++) next[i] = transition[option.places[i]][state[i]];
        for (const input of inputs) input[subject] = option.grade;
        test(set, inputs, depth + 1);
      }
      return;
    }
    let filled = 0;
    for (let i = 0; i < routes.length; i++) if (state[i] & routes[i].full) filled |= 1 << i;
    report.electiveClasses++;
    for (let j = 0; j < cores.length; j++) {
      const active = cores[j][0];
      const expected = Boolean(active & filled);
      const actual = checkEligibility(inputs[j], row[requirementKey], row).eligible;
      if (expected !== actual) throw new Error(JSON.stringify({
        code: row.jupas_code, grades: inputs[j], active, filled, expected, actual,
      }));
      report.eligibilityChecks++;
      if (actual) report.eligible++;
      else report.ineligible++;
    }
  }
  let products = 0;
  for (const set of choices) {
    const inputs = cores.map(([, core]) => Object.assign(Object.create(null), core));
    products += set.reduce((n, s) => n * classes.get(s).length, 1);
    test(set, inputs, 0);
    report.programmeSets++;
  }
  assert.equal(report.electiveClasses, products);
  assert.equal(report.eligibilityChecks, products * cores.length);
  assert.equal(report.eligibilityChecks, report.eligible + report.ineligible);
  assert.ok(report.eligible > 0 && report.ineligible > 0);
  return report;
}

async function worker({ source, rows }) {
  const engine = await import(source);
  assert.deepEqual(new Set(engine.DSE_GRADES.filter(Boolean)), new Set(grades));
  for (const row of rows) parentPort.postMessage([row.jupas_code, audit(row, engine)]);
}

async function main() {
  const { values } = parseArgs({ options: { codes: { type: "string" } } });
  const fingerprint = () => scoringFingerprint(cycle, ["scripts/audit_threshold_classes.mjs"]);
  const inputs = fingerprint();
  const version = read(runtime.version).trim();
  const all = JSON.parse(read(runtime.programmes));
  const codes = values.codes?.split(",");
  const rows = codes ? all.filter(row => codes.includes(row.jupas_code)) : all;
  assert.equal(new Set(all.map(row => row.jupas_code)).size, rosterSize);
  assert.equal(all.length, rosterSize);
  assert.equal(rows.length, codes?.length ?? rosterSize, "Unknown or duplicate code in --codes");
  const requested = Number(process.env.JUPAS_THRESHOLD_WORKERS ?? Math.min(4, availableParallelism()));
  assert.ok(Number.isSafeInteger(requested) && requested > 0, "Expected a positive integer worker count");
  const workers = Math.min(requested, rows.length);
  const { build } = await import("esbuild");
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(new URL("src/lib/", root)), contents:
      'export { checkEligibility, electiveCanTake } from "./calculator";' +
      'export { entryPolicy } from "./scoreBasis"; export { DSE_GRADES } from "./subjects";' },
    bundle: true, platform: "node", format: "esm", write: false, define: { __ADMISSION_CYCLE__: JSON.stringify(cycle) },
  });
  const source = "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64");
  const summary = { programmes: 0, routes: 0, subjectSets: bySize.reduce((a, b) => a + b),
    setsWithModules: choices.length, programmeSets: 0, coreClasses: 0, electiveClasses: 0,
    gradeChecks: 0, coreChecks: 0, eligibilityChecks: 0, eligible: 0, ineligible: 0, failures: 0 };
  const programmes = {};
  const threads = Array.from({ length: workers }, (_, i) => new Worker(new URL(import.meta.url), {
    workerData: { source, rows: rows.filter((_, j) => j % workers === i) },
  }));
  try {
    await Promise.all(threads.map(thread => new Promise((resolve, reject) => {
      thread.on("message", ([code, result]) => {
        programmes[code] = result;
        summary.programmes++;
        for (const key of Object.keys(result)) if (typeof result[key] === "number") summary[key] += result[key];
        if (codes || summary.programmes % 25 === 0) {
          console.log(summary.programmes + "/" + rows.length, code, summary.eligibilityChecks + " joint checks");
        }
      });
      thread.once("error", reject);
      thread.once("exit", status => status === 0 ? resolve() : reject(new Error("Worker exit " + status)));
    })));
  } finally {
    await Promise.all(threads.map(thread => thread.terminate()));
  }
  assert.equal(summary.programmes, rows.length);
  assert.equal(Object.keys(programmes).length, rows.length);
  assert.equal(summary.programmeSets, choices.length * rows.length);
  assert.equal(summary.coreChecks, 9 ** 3 * 3 * summary.routes);
  assert.equal(inputs, fingerprint(), "The data or scoring code changed during this run");
  assert.equal(version, read(runtime.version).trim());
  console.log(codes ? "Subset only, no report written" : "Academic threshold classes", summary);
  if (codes) return;
  const scope = {
    subjects: "Zero to four current Category A electives, at most one Technology and Living stream, plus no module, M1 or M2.",
    grades, gradeChecks: "Every grade for each elective and module in every encoded pool.",
    coreChecks: "Each route in isolation with passing electives. All three graded cores can be omitted or take any grade. CSD is omitted, U or A.",
    eligibilityChecks: "One checkEligibility call per joint combination of elective pool membership classes and active core route subsets, including no active route.",
    masks: "Bit zero is the base route. Following bits correspond to alternatives in published data order.",
    exclusions: "Scores, JS4502 score gate, retakes, Liberal Studies, legacy sciences, Applied Learning and Other Languages. This verifies encoded rules, not source transcription.",
  };
  const output = { cycle, version, fingerprint: inputs, scope, bySize, moduleChoices: 3, summary,
    programmes: Object.fromEntries(rows.map(({ jupas_code: code }) => [code, programmes[code]])), failures: [] };
  const dir = new URL(verificationDir + "/", root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL("threshold-classes.json", dir), JSON.stringify(output, null, 2) + "\n");
}

if (isMainThread) await main();
else await worker(workerData);
