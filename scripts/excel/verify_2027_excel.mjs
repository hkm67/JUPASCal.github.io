// Exercise the actual downloadable XLSX. Only disposable copies are edited.
// Each worker uses its own headless LibreOffice profile and output directory.
import { execFile } from "node:child_process";
import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { app, APL, CHI, CSD, DATA_VERSION, DSE, ENG, LANGUAGE_ROWS, LEVELS, LS, MATH, MODULES, ROOT, SCHOOLS, SLOTS, SUBJECTS,
  assertCurrentData, subjectLabel, readProgrammes } from "./app_2027.mjs";
import { APL_LABELS, CONTROL_ROW, CSD_LABELS, NO, RETAKE_ROW, YES } from "./tables_2027.mjs";
import { engineRow } from "./scoring_2027.mjs";
import { RESULT_COL } from "./model_2027.mjs";
import { FRONT } from "./views_2027.mjs";
import { JSZip, XML } from "./runtime_2027.mjs";

const run = promisify(execFile);
const { values } = parseArgs({ options: {
  seed: { type: "string", default: "2027" }, random: { type: "string", default: "96" },
  jobs: { type: "string", default: "2" }, limit: { type: "string" }, only: { type: "string" },
  keep: { type: "boolean", default: false }, "all-levels": { type: "boolean", default: false },
} });
for (const key of ["seed", "random", "jobs", "limit"]) {
  if (values[key] == null) continue;
  if (!/^\d+$/.test(values[key]) || !Number.isSafeInteger(Number(values[key]))
    || (["jobs", "limit"].includes(key) && Number(values[key]) === 0)) {
    throw new Error("Invalid numeric option --" + key);
  }
}
const programmes = readProgrammes();
const folder = join(ROOT, "build/2027-qa/excel");
const file = join(ROOT, "build/2027/2027-JUPAS-Cal.xlsx");
const keys = ["JS1050", "JS4501", "JS5313"];
const all = (a, b, c, electives = {}, csd = "A") =>
  ({ [CHI]: a, [ENG]: b, [MATH]: c, [CSD]: csd, ...electives });
const sci = { Chemistry: "5*", Physics: "5", Biology: "4" };
const [M1, M2] = MODULES;
const [fr, de, ja, ko, es, ur] = app.CAT_C_SUBJECTS;
const [b1, b2] = app.CAT_B_SUBJECTS;
const [b4, b3, bPass] = APL;

async function profiles() {
  const cases = [];
  const add = (name, grades, options = {}) => cases.push({ name, grades, retaken: [], ...options });
  add("strong", all("5", "5*", "5**", { [M1]: "5*", ...sci }));
  add("medicine-five", all("4", "5**", "5**", { Chemistry: "5**", Biology: "5**", [M2]: "5**" }), { detail: "JS4501" });
  add("medicine-six", all("4", "5**", "5**", { ...sci, [M2]: "5**" }), { detail: "JS4502" });
  add("all-categories", all("3", "4", "5", { [M2]: "5", ...sci, [b1]: b4, [b2]: b3, [ja]: "N1" }),
    { retaken: [ENG, "Physics"], percent: true, detail: "JS6626" });
  add("quick-7", all("5**", "5**", "5*", { Economics: "3", Chemistry: "1", [M1]: "5**" }),
    { digital: true, detail: "JS5312" });
  add("reserve", all("5**", "5**", "4", { Geography: "4", History: "3", Economics: "5**", [M2]: "5*" }), { includeM: false });
  add("ust-apl-zero", all("3", "3", "3", { ...sci, [b1]: bPass }), { detail: "JS5101" });
  add("ust-apl-bonus", all("3", "4", "2", { Biology: "3", Chemistry: "4", [b1]: b4, [b2]: bPass }), { detail: "JS5212" });
  add("no-core", { [M2]: "4", Physics: "5", Chemistry: "3", [ko]: "Grade 4" });
  add("no-csd", all("3", "3", "2", { Economics: "2", Chemistry: "2" }, "U"), { detail: "JS8507" });
  add("three-electives", { [CHI]: "2", [ENG]: "2", ...sci }, { detail: "JS8507" });
  add("extra-gate", all("5**", "5**", "5**", { Physics: "5**", Chemistry: "5**", Biology: "5**", [M1]: "5**" }),
    { detail: "JS4502" });
  add("retake-top", all("5**", "5**", "5**", { ...sci, [M2]: "5**" }),
    { retaken: [CHI, ENG, M2], detail: "JS4502" });
  add("combined", all("4", "3", "4", { "Combined Science: Biology + Chemistry": "5**", [M1]: "3", [fr]: "B1" }));
  add("overlapping-sciences", all("3", "3", "2", { Biology: "4", "Combined Science: Biology + Chemistry": "4" }));
  add("compatible-sciences", all("3", "3", "2", { Physics: "4", "Combined Science: Biology + Chemistry": "4" }));
  add("multiple-sittings", all("3", "3", "2", { Physics: "4", History: "3", Geography: "3",
    [fr]: "B1", [b1]: b4 }));
  add("renamed-apl", all("4", "3", "3", { "Film and Transmedia": b4, "Film Production": b3 }));
  add("two-apl", all("3", "3", "2", { [b1]: bPass, [b2]: b4 }), { detail: "JS9210" });
  add("two-apl-alone", all("3", "3", "2", { [b1]: b4, [b2]: b4 }));
  add("academic-with-apl", all("3", "3", "2", { [b1]: b4, [b2]: b4, Geography: "3" }));
  add("urdu", all("4", "4", "3", { [ur]: "A++", [b2]: bPass }));
  add("language-cutoff", all("3", "3", "2", { [es]: "A2", Biology: "3" }), { percent: true });
  add("two-languages", all("4", "4", "2", { Biology: "4", [ja]: "N1", [fr]: "C2" }), { detail: "JS2110" });
  add("language-only", all("3", "3", "2", { [ko]: "Grade 4", [de]: "B1", [es]: "C1", [ur]: "A++" }));
  add("language-ties", all("3", "4", "5", { [M1]: "4", [ja]: "N1", [es]: "C2", [fr]: "C2", [de]: "C2" }),
    { detail: "JS5313", retaken: [ja, es] });
  add("language-and-apl", all("3", "3", "2", { [ja]: "N3", [fr]: "A2", [b1]: b4, [b2]: b3 }));
  add("full", all("5**", "4", "5*", { [M2]: "5*", ...sci, History: "5", [b1]: b4, [b2]: b3, [LS]: "5**",
    [ja]: "N1", [fr]: "C2", [ur]: "A++", [ko]: "Grade 6" }),
    { digital: true, retaken: [CHI, "History", ko, LS], detail: "JS4501", percent: true });
  add("zero", all("U", "U", "U", { Economics: "U" }, "U"), { digital: true });
  add("blank", {}, { picks: [] });
  add("csd-only", { [CSD]: "A" }, { picks: ["JS****", "JS0000", "J?1000"] });
  add("ls-only", { [LS]: "5**" }, { picks: [], detail: "JS9210" });
  add("ls-2", { [CHI]: "3", [ENG]: "3", [MATH]: "2", [LS]: "2", Biology: "3", Economics: "3" });
  add("ls-5", { [CHI]: "3", [ENG]: "4", [MATH]: "2", [LS]: "5", [M2]: "2", History: "3" },
    { digital: true, detail: "JS8507" });
  add("ls-csd", all("4", "3", "4", { Physics: "3", [LS]: "5**", [M2]: "4" }), { detail: "JS9210" });
  add("ls-csd-pass", all("4", "3", "4", { Economics: "3", [LS]: "1", [M1]: "4" }));
  add("ls-csd-fail", all("3", "3", "3", { Biology: "4", [LS]: "5*", History: "4" }, "U"));
  add("duplicate-course", all("3", "4", "5", sci), { invalid: { B16: subjectLabel("Chemistry") } });
  add("missing-subject", all("3", "4", "5", sci), { invalid: { C18: "5*" } });
  add("wrong-language", all("3", "4", "5", { [fr]: "A2" }), { invalid: { C19: "N1" } });
  add("wrong-fourth-language", all("3", "4", "5", { [ja]: "N2", [de]: "B1", [ko]: "Grade 6", [fr]: "A2" }),
    { invalid: { C25: "N1" } });
  add("duplicate-language", all("3", "4", "5", { [fr]: "A2", [de]: "C2" }),
    { invalid: { B23: subjectLabel(fr) } });
  add("invalid-numeric", all("3", "4", "5", sci), { digital: true, invalid: { D9: 8 } });
  // Pasting can bypass Excel validation. Literal wildcard characters
  // must never select an option or upgrade a result.
  add("pasted-apl-star", all("3", "4", "5", { [b1]: bPass }), { invalid: { C20: "*" } });
  add("pasted-apl-pattern", all("3", "4", "5", { [b1]: b3, [b2]: bPass }), { invalid: { C21: "優異 ??*" } });
  add("pasted-language-pattern", all("3", "4", "5", { [fr]: "B2" }), { invalid: { B19: "*" } });
  add("pasted-dse-pattern", all("3", "4", "5", sci), { invalid: { C9: "5?" } });
  add("pasted-retake-invalid", all("3", "4", "5", sci), { invalid: { D31: "?" } });
  add("pasted-retake-no-grade", all("3", "4", "5", sci), { invalid: { D43: YES } });
  add("pasted-retake-english", all("3", "4", "5", sci),
    { retaken: [ENG], pasted: { D31: "No", D32: "Yes" }, detail: "JS6456" });
  // Cycle through all the Category C language *and grade* pairs, and each
  // Category A elective. The random cases below add other combinations.
  const other = [fr, de, ja, ko, es];
  const nextGrade = new Map(app.CAT_C_SUBJECTS.map(s => [s, 0]));
  for (let i = 0; i < 12; i++) {
    const grades = all(DSE[i % DSE.length], "4", "3");
    for (const subject of app.CAT_A_SUBJECTS.slice(i * 2, i * 2 + 2)) grades[subject] = DSE[i % DSE.length];
    for (const language of [ur, ...[0, 1, 2].map(j => other[(i * 3 + j) % other.length])]) {
      const levels = LEVELS.get(language);
      const count = nextGrade.get(language);
      grades[language] = levels[count % levels.length];
      nextGrade.set(language, count + 1);
    }
    add("all-levels-" + i, grades, { digital: i % 2 === 0 });
  }
  const legacy = JSON.parse(await readFile(join(ROOT, "scripts/excel/test_students.json"), "utf8"));
  for (const s of legacy) {
    const electives = Object.fromEntries(s.electives.map(e => [e.en, e.grade]));
    if (s.m12) electives[MODULES[s.m12.module - 1]] = s.m12.grade;
    add("legacy-" + s.name, all(s.cores.chi, s.cores.eng, s.cores.math, electives));
  }

  let seed = Number(values.seed);
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const sample = array => array[Math.floor(rand() * array.length)];
  const grade = () => sample(DSE);
  const varied = (name, grades, i) => {
    const retaken = Object.keys(grades).filter(s => s !== CSD && grades[s] !== "U" && rand() < 0.2);
    add(name, grades, { digital: i % 7 === 1, percent: i % 2 === 0, retaken,
      picks: [0, 1, 2].map(() => sample(programmes).jupas_code), detail: sample(programmes).jupas_code });
  };
  for (let i = 0; i < Number(values.random); i++) {
    const grades = all(grade(), grade(), grade(), {}, rand() < 0.1 ? "U" : "A");
    if (i % 4 === 0) {
      grades[LS] = grade();
      if (i % 8 === 0) delete grades[CSD];
    }
    if (rand() < 0.65) grades[sample(MODULES)] = grade();
    const choices = [...app.CAT_A_SUBJECTS];
    const n = i % 5;
    for (let j = 0; j < n; j++) {
      const s = sample(choices);
      choices.splice(choices.indexOf(s), 1);
      grades[s] = grade();
    }
    const languages = [...app.CAT_C_SUBJECTS];
    const languageCount = Math.floor(rand() * (LANGUAGE_ROWS.length + 1));
    for (let j = 0; j < languageCount; j++) {
      const language = sample(languages);
      languages.splice(languages.indexOf(language), 1);
      grades[language] = sample(LEVELS.get(language));
    }
    for (let j = 0; j < 2; j++) {
      const index = i * 2 + j;
      if (index < app.CAT_B_SUBJECTS.length || rand() < 0.4) {
        grades[app.CAT_B_SUBJECTS[index] ?? sample(app.CAT_B_SUBJECTS)] = sample([b4, b3, bPass]);
      }
    }
    varied("seed-" + values.seed + "-" + i, grades, i);
  }
  if (values["all-levels"]) {
    // Pack all grade options into valid student profiles. Shuffle the grade
    // order separately for every subject to vary neighbours and cutoffs.
    const shuffle = values => {
      const copy = [...values];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const packed = [];
    function place(subjects, capacity) {
      const remaining = new Map(subjects.map(s => [s, shuffle(LEVELS.get(s))]));
      let row = 0;
      while (remaining.size) {
        const options = shuffle(remaining.keys());
        for (let j = 0; j < options.length; j += capacity) {
          const profile = packed[row++] ??= {};
          for (const s of options.slice(j, j + capacity)) {
            const levels = remaining.get(s);
            profile[s] = levels.pop();
            if (!levels.length) remaining.delete(s);
          }
        }
      }
    }
    for (const s of [CHI, ENG, MATH, CSD, LS]) place([s], 1);
    place(MODULES, 1);
    place(app.CAT_A_SUBJECTS, 2);
    place(app.CAT_B_SUBJECTS, 2);
    place(app.CAT_C_SUBJECTS, LANGUAGE_ROWS.length);
    for (const [i, targets] of packed.entries()) {
      const grades = all(sample(["3", "4", "5**"]), sample(["3", "5", "5*"]), sample(["2", "4", "5*"]), targets);
      if (!Object.keys(grades).some(s => app.CAT_A_SUBJECTS.includes(s))) {
        for (const subject of shuffle(app.CAT_A_SUBJECTS).slice(0, i % 5)) grades[subject] = grade();
      }
      if (!MODULES.some(s => grades[s]) && rand() < 0.5) grades[sample(MODULES)] = grade();
      if (!app.CAT_C_SUBJECTS.some(s => grades[s]) && rand() < 0.6) {
        const subject = sample(app.CAT_C_SUBJECTS);
        grades[subject] = sample(LEVELS.get(subject));
      }
      varied("registry-" + values.seed + "-" + i, grades, i);
    }
  }
  return cases.filter(c => !values.only || c.name === values.only).slice(0, values.limit ? Number(values.limit) : undefined);
}

function inputs(profile) {
  const updates = { D5: profile.digital ? YES : NO, N12: profile.percent ? YES : NO, I5: profile.includeM === false ? NO : YES };
  (profile.picks ?? keys).forEach((code, i) => { updates["F" + (15 + 3 * i)] = code; });
  let a = 15, b = 20, language = 0;
  for (const [subject, grade] of Object.entries(profile.grades)) {
    let r;
    if (subject === CHI) r = 8;
    else if (subject === ENG) r = 9;
    else if (subject === MATH) r = 10;
    else if (subject === CSD) r = 11;
    else if (subject === LS) r = 22;
    else if (MODULES.includes(subject)) {
      r = 12;
      updates.D12 = subjectLabel(subject);
    } else {
      r = app.isCategoryBSubject(subject) ? b++ : app.isCategoryCSubject(subject) ? LANGUAGE_ROWS[language++] : a++;
      if (r == null || a > 19 || b > 22) throw new Error("Profile does not fit the workbook " + profile.name);
      updates["B" + r] = subjectLabel(subject);
    }
    if (!LEVELS.get(subject)?.includes(grade)) throw new Error("Invalid fixture grade " + subject + " " + grade);
    if (r === 11) updates.C11 = CSD_LABELS[grade === "A" ? 0 : 1];
    else if (LANGUAGE_ROWS.includes(r)) updates["C" + r] = grade;
    else if (r === 20 || r === 21) updates["C" + r] = APL_LABELS[APL.indexOf(grade)];
    else if (profile.digital) updates["D" + (r === 12 ? 13 : r)] = 7 - DSE.indexOf(grade);
    else updates["C" + r] = Number(grade) || grade;
    if (profile.retaken.includes(subject)) updates["D" + RETAKE_ROW(r)] = YES;
  }
  return { ...updates, ...profile.pasted, ...profile.invalid };
}

function document(text) {
  return XML.xml2js(text, { compact: true, ignoreDeclaration: true });
}

// Check the untouched download before running Calc. A conversion back to
// XLSX can repair or remove invalid settings and hide a packaging mistake.
async function preflight(original) {
  const zip = await JSZip.loadAsync(original);
  const read = path => zip.file(path).async("string");
  for (const part of Object.keys(zip.files)) {
    assert.doesNotMatch(part, /vbaProject|externalLinks|connections\.xml/i);
    if (part.endsWith(".rels")) assert.doesNotMatch(await read(part), /TargetMode="External"/);
  }
  const workbook = document(await read("xl/workbook.xml"))["x:workbook"];
  const sheets = workbook["x:sheets"]["x:sheet"].map(n => n._attributes);
  assert.deepEqual(sheets.filter(s => s.state !== "hidden").map(s => s.name), FRONT);
  assert.equal(workbook["x:calcPr"]._attributes.calcMode, "auto");
  assert.equal(workbook["x:calcPr"]._attributes.fullCalcOnLoad, "1");
  const names = new Map(workbook["x:definedNames"]["x:definedName"].map(n => [n._attributes.name, n._text]));
  const codes = `'選單'!$K$2:$K$${programmes.length + 1}`;
  let formulas = 0;
  for (const [i, { name }] of sheets.entries()) {
    const xml = await read(`xl/worksheets/sheet${i + 1}.xml`);
    assert.doesNotMatch(xml, /<x:c\b[^>]* t="e"|#REF!|#DIV\/0!|#VALUE!|#NAME\?|#N\/A|#NUM!|#NULL!|#SPILL!|#CALC!/, name);
    for (const [, expr] of xml.matchAll(/<x:f>([^<]+)<\/x:f>/g)) {
      assert(expr.length <= 8192, "Formula too long on " + name);
      formulas++;
    }
    if (name === "Input") {
      const cell = `<x:c r="B${CONTROL_ROW.version}" t="str"><x:v>${DATA_VERSION}</x:v>`;
      assert(xml.includes(cell), "Workbook data version differs from the app. Rebuild before testing.");
    }
    if (i < 2) {
      const cells = new Map();
      for (const [, props, value] of xml.matchAll(/<x:dataValidation ([^>]+)><x:formula1>([^<]+)<\/x:formula1>/g)) {
        const key = props.match(/\bsqref="([^"]+)"/)[1];
        assert.match(props, /showErrorMessage="1"/);
        if (!value.startsWith('"') && value !== "0") assert(names.has(value), "Missing validation name " + value);
        cells.set(key, names.get(value) ?? value);
      }
      for (const key of i ? ["C8"] : ["F15", "F18", "F21"]) assert.equal(cells.get(key), codes, name + "!" + key);
      if (!i) {
        for (const { row, subjects } of SLOTS) {
          if (subjects && subjects !== MODULES) assert(cells.has("B" + row));
          assert(cells.has("C" + row) && cells.has("D" + RETAKE_ROW(row)));
        }
        const languageLists = LANGUAGE_ROWS.map(r => cells.get("C" + r));
        assert.equal(new Set(languageLists).size, LANGUAGE_ROWS.length);
      }
    } else if (FRONT.includes(name)) {
      assert.match(xml, /<x:autoFilter ref="A\d+:[A-Z]+\d+"/, name);
      assert.match(xml, /<x:pane\b[^>]* state="frozen"/, name);
    }
  }
  console.log(`Workbook ${DATA_VERSION} contains ${formulas} formulas on ${sheets.length} sheets.`);
}

// Fixtures replace only the XML of the specific editable cells. Everything
// else, including the calculator formulas, is the original downloadable file.
async function inject(zip, part, replacements) {
  const xml = document(await zip.file(part).async("string"));
  const rows = xml["x:worksheet"]["x:sheetData"]["x:row"];
  for (const [key, value] of Object.entries(replacements)) {
    const row = rows.find(node => node._attributes.r === key.match(/\d+/)[0]);
    const cell = [row["x:c"]].flat().find(node => node._attributes.r === key);
    if (!cell || cell["x:f"]) throw new Error("Invalid input coordinate " + key);
    delete cell["x:v"];
    if (typeof value === "number") {
      cell._attributes.t = "n";
      cell["x:v"] = { _text: String(value) };
    } else {
      cell._attributes.t = "inlineStr";
      cell["x:is"] = { "x:t": { _text: value } };
    }
  }
  zip.file(part, XML.js2xml(xml, { compact: true }));
}

async function fixture(original, profile, destination) {
  const zip = await JSZip.loadAsync(original);
  await inject(zip, "xl/worksheets/sheet1.xml", inputs(profile));
  if (profile.detail) await inject(zip, "xl/worksheets/sheet2.xml", { C8: profile.detail });
  await writeFile(destination, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

async function recalculate(dir, files) {
  const profile = join(dir, "profile");
  const out = join(dir, "recalculated");
  await mkdir(out, { recursive: true });
  await mkdir(join(profile, "user"), { recursive: true });
  await writeFile(join(profile, "user/registrymodifications.xcu"),
    '<oor:items xmlns:oor="http://openoffice.org/2001/registry">' +
    '<item oor:path="/org.openoffice.Office.Calc/Formula/Load">' +
    '<prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>');
  await run(process.env.SOFFICE ?? "soffice", [
    "-env:UserInstallation=" + pathToFileURL(profile).href, "--headless", "--norestore", "--convert-to", "xlsx",
    "--outdir", out, ...files,
  ], { env: { ...process.env, HOME: dir, SAL_USE_VCLPLUGIN: "svp" }, timeout: 300000 });
  return out;
}

async function reader(path) {
  const zip = await JSZip.loadAsync(await readFile(path));
  const read = file => zip.file(file).async("string");
  const sheets = document(await read("xl/workbook.xml")).workbook.sheets.sheet;
  const strings = document(await read("xl/sharedStrings.xml")).sst.si.map(si => si.t?._text ?? "");
  const ids = new Map(sheets.map((s, i) => [s._attributes.name, i + 1]));
  const errors = [];
  async function sheet(name) {
    const xml = await read("xl/worksheets/sheet" + ids.get(name) + ".xml");
    const result = Object.create(null);
    for (const [, attrs, body] of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const key = attrs.match(/\br="([^"]+)"/)[1];
      const type = attrs.match(/\bt="([^"]+)"/)?.[1];
      const value = body?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (type === "e") errors.push(`${name}!${key} ${value}`);
      if (value != null) result[key] = type === "s" ? strings[Number(value)]
        : ["str", "e"].includes(type) ? value : Number(value);
    }
    return result;
  }
  return { sheet, errors };
}

function compare(actual, expected) {
  return typeof expected === "number"
    ? typeof actual === "number" && Math.abs(actual - expected) < 1e-7
    : (actual ?? "") === (expected ?? "");
}

async function checkOfferStatistics(sheet, check) {
  const latest = await sheet("Offer Statistics");
  const history = await sheet("Offer History");
  const bands = ["Total", "Band A", "Band B", "Band C", "Band D", "Band E"];
  let recent = 1, earlier = 1;
  for (const p of programmes) {
    const records = p.offer_statistics ?? [];
    const years = [...new Set([2026, ...records.map(o => o.Year)])].sort((a, b) => b - a);
    for (const year of years) {
      const row = year === 2026 ? ++recent : ++earlier;
      const cells = year === 2026 ? latest : history;
      const description = p.jupas_code + " " + year + " ";
      check(description + "code", cells["A" + row], p.jupas_code);
      check(description + "year", cells["C" + row], year);
      for (const [type, columns] of [["Application", "DEFGHI"], ["Offer", "JKLMNO"]]) {
        const record = records.find(o => o.Year === year && o.Type === type);
        bands.forEach((band, j) => check(description + type + " " + band,
          cells[columns[j] + row], record?.[band]));
      }
      const applications = cells["E" + row], offers = cells["K" + row];
      check(description + "ratio", cells["P" + row], offers && applications != null ? applications / offers : "");
    }
  }
  check("Extra comparison rows", latest["A" + (recent + 1)], "");
  check("Extra history rows", history["A" + (earlier + 1)], "");
}

async function verify(profile, path) {
  const { sheet, errors } = await reader(path);
  const result = await sheet("A123");
  const entered = await sheet("Input");
  const menu = await sheet("選單");
  const landing = await sheet("主頁");
  const detail = await sheet("All in One");
  const engine = await sheet("計分版");
  const summary = await sheet("Reference Score Calculation");
  const schools = {};
  for (const school of Object.values(SCHOOLS)) schools[school] = { data: await sheet(school), row: 6 };
  const differences = [];
  const check = (field, actual, expected) => {
    if (!compare(actual, expected)) differences.push({ field, actual, expected });
  };
  if (profile === tests[0]) {
    await checkOfferStatistics(sheet, check);
    for (const name of ["Retake 扣分", "Points", "Weights", "HKUST slots", "HKUST picks", "Pools", "入學要求", "Gates"]) {
      await sheet(name);  // read all cells at least once to catch formula errors
    }
  }
  const ready = !profile.invalid && Object.keys(profile.grades).length > 0;
  if (profile.name === "overlapping-sciences") assert.match(landing.F27, /Overlapping sciences/);
  if (profile.name === "compatible-sciences") check("No science warning", landing.F27, "");
  if (profile.name === "multiple-sittings") assert.match(landing.F27, /More than four electives/);
  check("Source version", entered["B" + CONTROL_ROW.version], DATA_VERSION);
  check("Input flagged", entered["B" + CONTROL_ROW.invalid], Number(!!profile.invalid));
  check("Input ready", entered["B" + CONTROL_ROW.ready], Number(ready));
  if (profile.name === "pasted-language-pattern") {
    for (let row = 2; row <= 11; row++) check("Invalid language option " + row, menu["J" + row], "");
  }
  if (!profile.invalid) {
    const seen = new Set();
    for (const [i, slot] of SLOTS.entries()) {
      const row = i + 2;
      const subject = SUBJECTS[entered["C" + row] - 1];
      const grade = profile.grades[subject];
      check("Grade " + slot.label, entered["D" + row], grade ?? "");
      check("Retaken " + slot.label, entered["G" + row], Number(profile.retaken.includes(subject)));
      if (grade) seen.add(subject);
    }
    check("Entered subjects", seen.size, Object.keys(profile.grades).length);
    const languages = Object.keys(profile.grades).filter(s => app.isCategoryCSubject(s));
    for (const [i, col] of ["J", "W", "Y", "AA"].entries()) {
      const levels = LEVELS.get(languages[i]) ?? [];
      for (let j = 0; j < 10; j++) {
        check(`Language ${i + 1} option ${j + 1}`, menu[col + (j + 2)], levels[j] ?? "");
      }
    }
  }
  const dse = s => profile.grades[s] ? 7 - DSE.indexOf(profile.grades[s]) : 0;
  const core = [CHI, ENG, MATH].map(dse);
  const elective = [...app.CAT_A_SUBJECTS, ...(profile.includeM === false ? [] : MODULES)].map(dse);
  const best = (grades, n) => [...grades].sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
  for (const n of [4, 5]) {
    check("Overview Best " + n, landing["G" + (n + 3)], ready ? best([...core, ...elective], n) : "");
    check("Overview 3C + " + (n - 3) + "X", landing["I" + (n + 3)], ready ? best(core, 3) + best(elective, n - 3) : "");
  }
  const expected = new Map();
  const rows = new Map();
  function checkComponents(code, row, score) {
    if (!rows.has(row)) rows.set(row, engineRow(row, null).counted);
    const contributions = rows.get(row);
    const points = new Map(score.selected.map(item => [item.subject, item.weightedScore]));
    for (const [i, s] of SLOTS.entries()) {
      const subject = SUBJECTS[entered["C" + (i + 2)] - 1];
      check(code + " contribution " + s.label, engine[contributions[i]], points.get(subject) ?? 0);
    }
  }
  for (const [i, p] of programmes.entries()) {
    const code = p.jupas_code;
    const web = app.buildProgrammeResult(p, profile.grades, profile.retaken);
    const score = web.calculation.totalScore;
    const entry = web.entryCalculation?.totalScore ?? score;
    const eligible = web.eligibility.eligible;
    const complete = !web.calculation.incomplete;
    const { median, uq, lq } = app.effectiveBenchmarks(p);
    const gap = mark => ready && score && complete && mark ? (score - mark) / (profile.percent ? mark : 1) : "";
    const status = ready ? (eligible ? "符合 Yes" : "未符 No") : "";
    expected.set(code, { score, entry, status, gaps: [gap(uq), gap(median), gap(lq)] });
    if (!profile.invalid) {
      checkComponents(code, result[RESULT_COL.scoreRow + (i + 2)], web.calculation);
      checkComponents(code, result[RESULT_COL.entryRow + (i + 2)], web.entryCalculation ?? web.calculation);
      for (const [key, wanted] of Object.entries({ code, score, entry, eligible: Number(eligible), complete: Number(complete) })) {
        check(code + " " + key, result[RESULT_COL[key] + (i + 2)], wanted);
      }
    }
    const school = schools[SCHOOLS[p.institution]];
    const records = p.offer_statistics?.filter(o => o.Year === 2026) ?? [];
    const applications = records.find(o => o.Type === "Application");
    const offers = records.find(o => o.Type === "Offer");
    const competition = offers?.["Band A"] && applications ? applications["Band A"] / offers["Band A"] : "—";
    for (const [label, cells, row] of [["reference", summary, i + 6], ["school", school.data, school.row++]]) {
      check(code + " " + label + " code", cells["A" + row], code);
      check(code + " " + label + " compare", cells["E" + row], ready ? score : "");
      check(code + " " + label + " entry", cells["F" + row], ready ? entry : "");
      check(code + " " + label + " eligible", cells["G" + row], status);
      check(code + " " + label + " gap", cells["J" + row], gap(median));
      if (profile === tests[0]) {
        check(code + " " + label + " offers", cells["N" + row], offers?.Total ?? "—");
        check(code + " " + label + " competition", cells["O" + row], competition);
      }
    }
  }
  const choices = profile.picks ?? keys;
  for (let i = 0; i < 3; i++) {
    const row = 15 + 3 * i;
    const choice = expected.get(choices[i]);
    check("A" + (i + 1) + " compare", landing["M" + row], ready && choice ? choice.score : "");
    check("A" + (i + 1) + " entry", landing["N" + row], ready && choice ? choice.entry : "");
    check("A" + (i + 1) + " eligibility", landing["O" + row], choice?.status ?? "");
    (choice?.gaps ?? ["", "", ""]).forEach((gap, j) =>
      check("A" + (i + 1) + " gap " + j, landing["JKL"[j] + (row + 1)], gap));
  }
  if (profile.detail === "JS5312") {
    check("Business engagement activities do not set interview dates", detail.J14, "—");
    assert.match(detail.C48, /final Band A/);
    assert.match(detail.C48, /excludes the bonus/);
  }
  if (profile.detail === "JS5313") {
    check("Global Business interview", detail.J14, "放榜後 After");
    assert.match(detail.C47, /Required and assessed/);
    assert.match(detail.C48, /academic results only/);
  }
  const chosen = expected.get(profile.detail ?? choices[0]);
  check("All in One score", detail.G8, ready && chosen ? chosen.score : "");
  check("All in One entry", detail.H8, ready && chosen ? chosen.entry : "");
  check("All in One eligibility", detail.I8, chosen?.status ?? "");
  (chosen?.gaps ?? ["", "", ""]).forEach((gap, j) => check("All in One gap " + j, detail["FGH"[j] + 14], gap));
  const mapped = programmes.findIndex(p => p.jupas_code === (profile.detail ?? choices[0])) + 2;
  for (const [key, column] of [["scoreRow", "H"], ["entryRow", "K"]]) {
    const engineCells = chosen ? engineRow(result[RESULT_COL[key] + mapped], null).counted : [];
    SLOTS.forEach((s, i) => check("All in One " + key + " " + s.label,
      detail[column + (21 + i)], ready && chosen && entered["E" + (i + 2)] ? engine[engineCells[i]] : ""));
  }
  if (errors.length || differences.length) {
    return { profile: profile.name, errors: errors.slice(0, 25), errorCount: errors.length,
      differences, inputs: entered };
  }
  return null;
}

const tests = await profiles();
if (!tests.length) throw new Error("No test cases matched the options");
const grades = tests.filter(t => !t.invalid).flatMap(t => Object.entries(t.grades));
const languages = new Set(grades.filter(([s]) => app.isCategoryCSubject(s)).map(([s, g]) => s + "/" + g));
const languageLevels = app.CAT_C_SUBJECTS.reduce((sum, s) => sum + LEVELS.get(s).length, 0);
const subjects = new Set(grades.map(([s]) => s));
const observed = new Set(grades.map(([s, g]) => JSON.stringify([s, g])));
const levelCount = [...LEVELS.values()].reduce((sum, levels) => sum + levels.length, 0);
console.log(`Sampling ${subjects.size}/${SUBJECTS.length} subjects and ${languages.size}/${languageLevels} language results.`);
console.log(`The sample covers ${observed.size}/${levelCount} individual subject and grade pairs.`);
if (values["all-levels"] && !values.only && !values.limit) {
  for (const [s, levels] of LEVELS) for (const g of levels) {
    assert(observed.has(JSON.stringify([s, g])), "Missing grade coverage for " + s + " " + g);
  }
}
const concurrency = Number(values.jobs);
const original = await readFile(file);
await preflight(original);
await mkdir(folder, { recursive: true });
const scratch = await mkdtemp(join(folder, "qa-"));
const bad = [];
let next = 0;
let checked = 0;
console.log(`Checking ${tests.length} profiles × ${programmes.length} programmes in ${scratch}`);
async function worker(id) {
  const dir = join(scratch, String(id));
  await mkdir(dir);
  while (next < tests.length) {
    const cases = tests.slice(next, next += 4);
    const files = cases.map(t => join(dir, t.name + ".xlsx"));
    for (const [i, t] of cases.entries()) await fixture(original, t, files[i]);
    const out = await recalculate(dir, files);
    for (const t of cases) {
      const report = await verify(t, join(out, t.name + ".xlsx"));
      if (report) {
        bad.push(report);
        console.error(t.name, report.errorCount, "errors", report.differences.length, "differences",
          report.errors.slice(0, 2), report.differences.slice(0, 3));
      }
      checked++;
      if (checked % 10 === 0) console.log(`${checked}/${tests.length} recalculated`);
    }
  }
}
const workers = await Promise.allSettled(Array.from({ length: Math.min(concurrency, tests.length) }, (_, i) => worker(i)));
for (const result of workers) if (result.status === "rejected") throw result.reason;
if (bad.length) {
  await writeFile(join(scratch, "failures.json"), JSON.stringify(bad, null, 2));
  throw new Error(`${bad.length} failed profiles in ${scratch}`);
}
assertCurrentData();
assert((await readFile(file)).equals(original), "The workbook changed during verification. Run the audit again.");
if (!values.keep) await rm(scratch, { recursive: true, force: true });
const invalid = tests.filter(t => t.invalid).length;
console.log(`Passed ${(checked - invalid) * programmes.length} comparisons of both scores, eligibility and published gaps. Seed ${values.seed}.`);
console.log(`Checked ${invalid} invalid profiles across all programme views.`);
