// Workbook addresses and policy tables. A column in Points maps each
// subject/grade pair once, then the rows above look up the student's inputs.
// Weight and pool columns are indexed by subject alone.
import { app, APL, CSD, DATA_VERSION, DSE, LANGUAGE_ROWS, LEVELS, LS, MODULES, SLOT, SLOTS, SUBJECTS, subjectLabel } from "./app_2027.mjs";

export function col(n) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError("Invalid column " + n);
  return n > 26 ? col(Math.floor((n - 1) / 26)) + col((n - 1) % 26 + 1) : String.fromCharCode(64 + n);
}

export const addr = (sheet, column, row) => `'${sheet}'!$${column}$${row}`;
export const home = (key, row) => addr("主頁", key, row);
export const input = (key, row) => addr("Input", key, row);
export const together = (first, last) => first + ":" + last.split("!").at(-1);
export const slots = fn => SLOTS.map((s, i) => fn(i, s));
export const symbols = (firstColumn, row, sheet) => slots(i => sheet
  ? addr(sheet, col(firstColumn + i), row) : col(firstColumn + i) + row);
export const across = cells => together(cells[0], cells.at(-1));
export const names = prefix => slots((i, s) => prefix + " " + s.label);
export const joinSum = parts => parts.length ? `SUM(${parts.join(",")})` : "0";
export const asFormula = expr => "=" + expr;
const gradeCells = SLOTS;
export const YES = "是 Yes";
export const NO = "否 No";
export const APL_LABELS = ["優異 II  Dist. II", "優異 I  Dist. I", "達標  Attained", "U"];
export const CSD_LABELS = ["達標  A", "未達標  U"];
export const DSE_DISPLAY = DSE.map(g => Number(g) || g);
const last = SLOTS.length + 1;
const controls = ["digital", "includeM", "ready", "retaker", "sameApL", "topGrades", "aplEntered", "invalid", "percent", "version"];
export const CONTROL_ROW = Object.fromEntries(controls.map((key, i) => [key, last + i + 1]));
export const control = key => input("B", CONTROL_ROW[key]);
export const READY = control("ready");
export const RETAKER = control("retaker");
export const SAME_APL = control("sameApL");
export const TOP_GRADES = control("topGrades");
export const APL_ENTERED = control("aplEntered");
export const RETAKE_ROW = row => row + 23;
export const allowedLS = (programme, value) => programme.liberal_studies?.only_if_csd_not_taken
  ? `IF(${input("D", SLOT.CSD + 2)}="",${value},0)` : value;

export class Grid {
  constructor(sheet, headings) {
    this.sheet = sheet;
    this.rows = [headings];
  }
  get next() { return this.rows.length + 1; }
  append(...row) {
    if (row.length !== this.rows[0].length) {
      throw new Error(`${this.sheet} row ${this.next} has ${row.length} columns, expected ${this.rows[0].length}`);
    }
    this.rows.push(row);
    return this.rows.length;
  }
}

const ALL_PAIRS = SUBJECTS.flatMap(s => LEVELS.get(s).map(g => [s, g]));
const FIRST_KEY = gradeCells.length + 2; // blank sentinel precedes all official options
const matchValue = text => `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(${text},"~","~~"),"*","~*"),"?","~?")`;
const yes = cell => `OR(${cell}="${YES}",${cell}="是")`;
const present = cell => `AND(${cell}<>"",${cell}<>"U")`;
const range = (sheet, column, row, count) => together(addr(sheet, column, row), addr(sheet, column, row + count - 1));

export function createMenu(programmes) {
  const grid = new Grid("選單", ["ID", "科目 Subject", "English", "Course", "分數 Level", "Points", "應用學習 ApL",
    "Result", "語文 Language", "Level", "編號 Code", ...app.CAT_C_SUBJECTS.map(app.shortSubjectName),
    "Elective 2", "Elective 3", "Elective 4", "ApL 2",
    ...LANGUAGE_ROWS.slice(1).flatMap((_, i) => ["Language " + (i + 2), "Level " + (i + 2)])]);
  const labels = SUBJECTS.map(subjectLabel);
  if (new Set(labels).size !== SUBJECTS.length) throw new Error("Duplicate subject menu label");
  if (app.CAT_C_SUBJECTS.length !== 6) throw new Error("Review the 2027 language selector");
  const languageLevels = app.CAT_C_SUBJECTS.map(s => LEVELS.get(s));
  const maxLevels = Math.max(...languageLevels.map(levels => levels.length));
  for (let i = 0; i < Math.max(SUBJECTS.length, programmes.length); i++) {
    const s = SUBJECTS[i];
    const r = i + 2;
    const filtered = (subjects, previous) => {
      if (!subjects.includes(s)) return null;
      const used = previous.map(row => `B${r}=${home("B", row)}`).join(",");
      return `=IF(OR(${used}),"",B${r})`;
    };
    const languageLevel = row => {
      if (i >= maxLevels) return null;
      const index = `MATCH(${matchValue(home("B", row))},$I$2:$I$7,0)`;
      const level = `INDEX(L${r}:Q${r},1,${index})`;
      return `=IF(ISNUMBER(${index}),IF(ISBLANK(${level}),"",${level}),"")`;
    };
    grid.append(s ? i + 1 : null, labels[i] ?? null, s ?? null,
      s ? SUBJECTS.indexOf(app.courseIdentity(s)) + 1 : null, DSE_DISPLAY[i] ?? null,
      DSE_DISPLAY[i] != null ? 7 - i : null, APL_LABELS[i] ?? null, APL[i] ?? null,
      app.CAT_C_SUBJECTS[i] ? subjectLabel(app.CAT_C_SUBJECTS[i]) : null,
      languageLevel(19), programmes[i]?.jupas_code ?? null,
      ...languageLevels.map(levels => levels[i] ?? null),
      ...[1, 2, 3].map(n => filtered(app.CAT_A_SUBJECTS, [15, 16, 17].slice(0, n))),
      filtered(app.CAT_B_SUBJECTS, [20]), ...LANGUAGE_ROWS.slice(1).flatMap((row, i) =>
        [filtered(app.CAT_C_SUBJECTS, LANGUAGE_ROWS.slice(0, i + 1)), languageLevel(row)]));
  }
  return grid;
}

export function menuSubjects(options, slot) {
  const start = SUBJECTS.indexOf(options[0]);
  if (start < 0 || options.some((s, i) => s !== SUBJECTS[start + i])) throw new Error("Invalid subject options");
  const language = LANGUAGE_ROWS.indexOf(slot);
  const source = language > 0 ? col(20 + 2 * language) : { 16: "R", 17: "S", 18: "T", 21: "U" }[slot] ?? "B";
  return range("選單", source, start + 2, options.length);
}

export function menuLanguageGrades(slot) {
  const language = LANGUAGE_ROWS.indexOf(slot);
  if (language < 0) throw new Error("Unknown language slot " + slot);
  const count = Math.max(...app.CAT_C_SUBJECTS.map(s => LEVELS.get(s).length));
  return range("選單", language ? col(21 + 2 * language) : "J", 2, count);
}

function gradeInput(s) {
  const grade = home("C", s.row);
  if (s.fixed === CSD) {
    return `IF(OR(${grade}="${CSD_LABELS[0]}",${grade}="達標",${grade}="Attained"),"A",IF(OR(${grade}="${CSD_LABELS[1]}",${grade}="不達標"),"U",${grade}&""))`;
  }
  if (s.subjects === app.CAT_B_SUBJECTS) {
    const choices = range("選單", "G", 2, APL.length);
    const canonical = range("選單", "H", 2, APL.length);
    // Excel's exact MATCH still interprets wildcards. A pasted "*" must
    // fail validation instead of selecting the first (Distinction II) label.
    const index = `MATCH(${matchValue(grade)},${choices},0)`;
    return `IF(ISNUMBER(${index}),INDEX(${canonical},${index}),${grade}&"")`;
  }
  if (s.subjects === app.CAT_C_SUBJECTS) return grade + '&""';
  const digital = home("D", s.row === 12 ? 13 : s.row);
  return `IF(${control("digital")},IF(${digital}="","",IF(IF(ISNUMBER(${digital}),AND(${digital}>=0,${digital}<=7,MOD(${digital},1)=0),FALSE),INDEX(${range("選單", "E", 2, DSE.length)},8-${digital})&"","?")),${grade}&"")`;
}

export function createInputs() {
  const grid = new Grid("Input", ["Slot", "Subject", "Subject ID", "Grade", "Grade ID", "Overview", "Retake",
    "Invalid", "Tie order", "Course", "Present", "Lookup key", "Top grade"]);
  const pairs = range("Points", "A", FIRST_KEY + 1, ALL_PAIRS.length);
  const subjects = range("選單", "B", 2, SUBJECTS.length);
  for (const s of gradeCells) {
    const r = grid.next;
    const subject = s.subjects === MODULES ? home("D", 12) : home("B", s.row);
    const category = s.subjects ? menuSubjects(s.subjects) : null;
    const retake = home("D", RETAKE_ROW(s.row));
    const repeated = `OR(${yes(retake)},${retake}="Yes")`;
    const invalidRetake = `NOT(OR(${repeated},${retake}="",${retake}="${NO}",${retake}="否",${retake}="No"))`;
    const subjectIndex = s.fixed ? SUBJECTS.indexOf(s.fixed) + 1
      : `=IF(AND(B${r}<>"",ISNUMBER(MATCH(${matchValue("B" + r)},${category},0))),MATCH(${matchValue("B" + r)},${subjects},0),0)`;
    const dse = s.fixed !== CSD && r <= 9;
    const overview = dse ? `=IF(OR(E${r}=0,${r === 5 ? "NOT(" + control("includeM") + ")" : "FALSE"}),0,8-MATCH(${matchValue("D" + r)},${range("Points", "D", FIRST_KEY + 1, DSE.length)},0))` : null;
    const duplicate = !s.fixed && s.subjects !== MODULES
      ? `,AND(C${r}>0,COUNTIFS($C$2:$C$${last},C${r})>1)` : "";
    const label = s.fixed ? subjectLabel(s.fixed) : `=${subject}&""`;
    grid.append(s.label, label, subjectIndex, "=" + gradeInput(s),
      `=IF(OR(D${r}="",C${r}=0),0,IF(ISNUMBER(MATCH(L${r},${pairs},0)),MATCH(L${r},${pairs},0),0))`,
      overview, `=--AND(C${r}>0,${repeated})`,
      `=--OR(AND(D${r}<>"",E${r}=0),AND(B${r}<>"",C${r}=0),${invalidRetake},AND(${repeated},D${r}="")${duplicate})`,
      `=IF(C${r}=0,0,1+COUNTIFS($C$2:$C$${last},">"&C${r}))`,
      `=IF(C${r}=0,0,INDEX(${range("選單", "D", 2, SUBJECTS.length)},C${r}))`,
      `=--AND(E${r}>0,${present("D" + r)})`,
      `=C${r}&"/"&${matchValue("D" + r)}`,
      `=--(D${r}="5**")`);
  }
  const values = {
    digital: "=" + yes(home("D", 5)), includeM: "=" + yes(home("I", 5)),
    ready: `=AND(SUM(H2:H${last})=0,COUNTIFS(E2:E${last},">0")>0)`,
    retaker: `=SUM(G2:G${last})>0`, sameApL: "=AND(J10>0,J10=J11)",
    topGrades: `=SUM(M2:M${last})-M${SLOT.LS + 2}`, aplEntered: "=MAX(K10:K11)",
    invalid: `=SUM(H2:H${last})>0`, percent: "=" + yes(home("N", 12)), version: DATA_VERSION,
  };
  for (const key of controls) grid.rows.push([key, values[key]]);
  return grid;
}

export class PolicyTable extends Grid {
  constructor(sheet, byGrade) {
    super(sheet, ["Key", "Subject", "Course", "Result"]);
    this.byGrade = byGrade;
    this.cache = new Map();
    this.keys = byGrade ? ALL_PAIRS : SUBJECTS.map(s => [s]);
    for (const s of gradeCells) this.append(s.label, null, null, null);
    this.append("Missing", null, null, null);
    for (const [s, g] of this.keys) {
      const id = SUBJECTS.indexOf(s) + 1;
      this.append(g ? id + "/" + g : id, s, app.courseIdentity(s), g ?? null);
    }
  }
  add(label, convert) {
    const values = this.keys.map(([s, g]) => Number(convert(s, g)));
    if (values.some(v => !Number.isFinite(v))) throw new Error("Invalid policy " + label);
    const key = values.join(",");
    if (!this.cache.has(key)) {
      const letter = col(this.rows[0].push(label));
      for (let row = 2; row <= gradeCells.length + 1; row++) {
        const id = input(this.byGrade ? "E" : "C", row);
        this.rows[row - 1].push(`=INDEX(${letter}$${FIRST_KEY}:${letter}$${this.rows.length},1+${id})`);
      }
      this.rows[FIRST_KEY - 1].push(0);
      values.forEach((v, i) => this.rows[FIRST_KEY + i].push(v));
      this.cache.set(key, gradeCells.map((_, i) => addr(this.sheet, letter, i + 2)));
    }
    return this.cache.get(key);
  }
}

export function basePoints(p, subject, grade) {
  if (grade === "U" || (p.allow_m1_m2 === false && MODULES.includes(subject))) return 0;
  if (subject === LS) return app.liberalStudiesPoints(p, grade);
  const table = p.score_conversion_table;
  if (app.isCategoryBSubject(subject)) {
    return app.categoryBAccepted(p, subject) ? app.categoryBBasePoints(p, subject, grade) ?? 0 : 0;
  }
  if (app.isCategoryCSubject(subject)) {
    return app.acceptsCategoryC(p) ? app.categoryCBasePoints(p, subject, grade, table.category_c ?? {}) ?? 0 : 0;
  }
  return table.category_a[grade] ?? 0;
}
