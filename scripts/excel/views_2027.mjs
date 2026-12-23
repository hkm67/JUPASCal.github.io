// Student-facing sheets. Retain the 2026 grade, Band A and programme lookup
// addresses while replacing the inherited drawing overlays with native cells.
import { app, INPUTS, MODULES, SCHOOLS, SLOTS, SUBJECTS, subjectLabel } from "./app_2027.mjs";
import { addr, APL_LABELS, col, control, CSD_LABELS, input, menuLanguageGrades, menuSubjects, NO, READY, RETAKE_ROW, together, YES } from "./tables_2027.mjs";
import { DETAIL_INDEX, PICK_INDEX, PICK_ROWS, ref, RESULT_COL, sittingText } from "./model_2027.mjs";
import { engineRow } from "./scoring_2027.mjs";

const INK = "#392635";
const MUTED = "#705363";
const BERRY = "#941647";
const ROSE = "#F6DFE8";
const PALE = "#FDF6F9";
const CREAM = "#FFF1C8";
const PEACH = "#FCE7D8";
const WHITE = "#FFFFFF";
const WARNING = { fill: "#FFE3DE", font: { bold: true, color: "#9A241E" } };
const SCORE = "0.000";
const GAP = "+0.000;-0.000;0.000";
const PERCENT = "+0.0%;-0.0%;0.0%";
const FONT = { name: "Arial", size: 10, color: INK };
const PAIRS = [YES, NO];

function setup(sheet, widths, height, rows, color = BERRY) {
  sheet.showGridLines = false;
  sheet.tabColor = color;
  const range = sheet.getRangeByIndexes(0, 0, rows, widths.length);
  range.format.font = FONT;
  range.format.verticalAlignment = "center";
  range.format.rowHeight = height;
  widths.forEach((w, i) => { sheet.getCell(0, i).format.columnWidth = w; });
}

function put(sheet, area, value, format = {}) {
  const range = sheet.getRange(area);
  if (area.includes(":")) range.merge();
  if (value !== null) sheet.getRange(area.split(":")[0]).write([[value]]);
  range.format = { verticalAlignment: "center", ...format };
  return range;
}

function band(sheet, area, value, background = ROSE) {
  return put(sheet, area, value, { fill: background, font: { ...FONT, bold: true, color: BERRY } });
}

function heading(sheet, area, value) {
  return put(sheet, area, value, { font: { ...FONT, size: 16, color: BERRY, bold: true },
    borders: { bottom: { style: "thin", color: BERRY } } });
}

function note(sheet, area, value) {
  return put(sheet, area, value, { wrapText: true, font: { ...FONT, color: MUTED } });
}

function headers(sheet, row, column, labels) {
  const block = sheet.getRangeByIndexes(row - 1, column - 1, 1, labels.length);
  block.values = [labels];
  block.format = { fill: BERRY, font: { ...FONT, color: WHITE, bold: true },
    horizontalAlignment: "center", verticalAlignment: "center", wrapText: true,
    borders: { insideVertical: { style: "thin", color: WHITE } } };
}

function choice(sheet, area, options, initial = null) {
  const cell = put(sheet, area, initial, { fill: CREAM, font: { ...FONT, color: "#573D12", bold: true },
    horizontalAlignment: "center", wrapText: true,
    borders: { bottom: { color: WHITE, style: "thin" }, right: { color: WHITE, style: "thin" } } });
  const rule = Array.isArray(options) ? { type: "list", values: options } : { type: "list", formula1: options };
  cell.dataValidation = { rule };
  return cell;
}

function setHeights(sheet, rows) {
  for (const [height, entries] of Object.entries(rows)) {
    for (const row of entries) sheet.getRange("A" + row).format.rowHeight = Number(height);
  }
}

function percentStyle(range, test) {
  range.setNumberFormat(GAP);
  range.conditionalFormats.addCustom(test, { numberFormat: PERCENT });
}

const codes = n => together(addr("選單", "K", 2), addr("選單", "K", n + 1));
const valid = (condition, result, otherwise = '""') => `IF(${condition},${result},${otherwise})`;
const eligibleText = cell => `IF(${cell}=1,"符合 Yes","未符 No")`;

function picker(n, row) {
  const idx = input("C", row);
  const value = key => `INDEX(${together(ref(key, 2), ref(key, n + 1))},${idx})`;
  const lookup = (key, blank = '""', gate = "TRUE") => {
    const expr = value(key);
    return "=" + valid(`AND(${idx}>0,${gate})`, valid(`NOT(ISBLANK(${expr}))`, expr, blank));
  };
  const selected = result => "=" + valid(idx + ">0", result);
  return { idx, value, lookup, selected, ready: `AND(${idx}>0,${READY})` };
}

function addGradeEntry(sheet) {
  band(sheet, "B5:C5", "快速輸入  Numeric mode (0–7)");
  choice(sheet, "D5", PAIRS, NO);
  note(sheet, "B6:D6", "選「是」後在右欄輸入 0–7。  0 = U, 6 = 5*, 7 = 5**");
  headers(sheet, 7, 2, ["核心科目  Core", "等級  Grade", "0–7"]);
  headers(sheet, 14, 2, ["選修科目  Electives", "等級  Grade", "0–7"]);
  for (const s of INPUTS) {
    const r = s.row;
    const bad = input("H", SLOTS.indexOf(s) + 2);
    if (s.fixed || s.subjects === MODULES) {
      put(sheet, "B" + r, s.fixed ? subjectLabel(s.fixed) : "延伸數學  M1 / M2", { fill: PALE });
    } else {
      const cell = choice(sheet, "B" + r, menuSubjects(s.subjects, r));
      cell.format.horizontalAlignment = "left";
    }
    if (r === 11) {
      choice(sheet, "C11", CSD_LABELS);
      note(sheet, "D11", "單元 Module");
    } else if (s.subjects === app.CAT_C_SUBJECTS) {
      choice(sheet, "C" + r, menuLanguageGrades(r));
      note(sheet, "D" + r, "丙類 " + s.label);
    } else if (r === 20 || r === 21) {
      choice(sheet, "C" + r, APL_LABELS);
      note(sheet, "D" + r, "乙類 ApL");
    } else {
      choice(sheet, "C" + r, "'選單'!$E$2:$E$9");
      const quick = "D" + (r === 12 ? 13 : r);
      sheet.getRange(quick).dataValidation = { rule: { type: "whole", operator: "between", formula1: 0, formula2: 7 } };
      sheet.getRange(quick).format.fill = CREAM;
      sheet.getRange(quick).format.horizontalAlignment = "center";
      sheet.getRange(quick).conditionalFormats.addCustom('$D$5="否 No"', { fill: "#F3EFF1", font: { color: MUTED } });
      sheet.getRange("C" + r).conditionalFormats.addCustom('$D$5="是 Yes"', { fill: "#F3EFF1", font: { color: MUTED } });
    }
    const retake = RETAKE_ROW(r);
    put(sheet, "B" + retake, `=B${r}&""`, { wrapText: true, fill: PALE });
    put(sheet, "C" + retake, "=" + input("D", SLOTS.indexOf(s) + 2) + '&""', { wrapText: true });
    choice(sheet, "D" + retake, PAIRS, NO);
    // A local flag keeps Excel conditional formatting independent of external references.
    put(sheet, "T" + r, "=" + bad);
    sheet.getRange(`B${r}:D${r}`).conditionalFormats.addCustom(`$T${r}=1`, WARNING);
    sheet.getRange("D" + retake).conditionalFormats.addCustom(`$T${r}=1`, WARNING);
  }
  choice(sheet, "D12", MODULES.map(subjectLabel), "M1");
  note(sheet, "B13:C13", "M1 / M2 快速輸入  Numeric grade");
  note(sheet, "F41:R41", "乙類優異 I / II  =  Attained with Distinction (I) / (II)");
  note(sheet, "F42:R42", "請勿重複選科。  Enter each course once, including renamed ApL courses.");
  note(sheet, "F43:R43", "申請及取錄統計見 Offer Statistics（2026）及 Offer History（較早年份）。  Filter either sheet by code to compare application and offer counts.");
  band(sheet, "B28:D28", "重考科目  Retaken subjects");
  note(sheet, "B29:D29", "只標記曾重考的科目。  Mark only subjects you retook.");
  headers(sheet, 30, 2, ["核心科目  Core", "等級 Grade", "重考?"]);
  headers(sheet, 37, 2, ["選修科目  Electives", "等級 Grade", "Retake?"]);
}

function homepage(sheet, model) {
  setup(sheet, [3, 39, 20, 14, 5, 14, 14, 21, 13, 12, 13, 12, 13, 13, 15, 10, 12, 15, 3, 4], 21, 48);
  heading(sheet, "B2:D2", "2027 JUPAS 計分器  JUPAS Cal");
  note(sheet, "B3:D3", "請在黃色格輸入資料。  Enter grades and codes in yellow.");
  addGradeEntry(sheet);
  band(sheet, "F5:H5", "分數概覽包括 M1 / M2?   Include in overview?");
  choice(sheet, "I5", PAIRS, YES);
  note(sheet, "F6:I6", "未計比重  Unweighted DSE   5* = 6   5** = 7");
  const scores = "'Input'!$F$2:$F$9";
  const elective = "'Input'!$F$5:$F$9";
  for (const [r, n] of [[7, 4], [8, 5]]) {
    const best = Array.from({ length: n }, (_, i) => `LARGE(${scores},${i + 1})`).join("+");
    put(sheet, "F" + r, "Best " + n);
    put(sheet, "G" + r, "=" + valid(READY, best), { fill: PALE, horizontalAlignment: "center", font: { ...FONT, bold: true } });
    put(sheet, "H" + r, `3 核心 + ${n - 3} 選修   3C + ${n - 3}X`);
    const corePlus = `SUM('Input'!$F$2:$F$4)+LARGE(${elective},1)` + (n === 5 ? `+LARGE(${elective},2)` : "");
    put(sheet, "I" + r, "=" + valid(READY, corePlus), { fill: PALE, horizontalAlignment: "center", font: { ...FONT, bold: true } });
  }
  band(sheet, "F2:R2", `入學年度 2027   收生數據 2026      2027 entry with 2026 admission data      ${model.programmes.length} programmes`);
  note(sheet, "F3:R3", "先輸入成績，再在下方選擇三個課程。  Enter grades, then select up to three programmes. Use All in One for a full breakdown.");
  note(sheet, "J5:R6", "比較分按各課程列明的公式計算，與 2026 年收生數據比較。\nThe comparison score uses the formula shown for each course. Gaps use that score.");
  note(sheet, "J7:R8", "2027 入學分按本年度公式計算。資格只反映基本學術要求。\nThe 2027 score uses current rules. Meeting the minimum requirements does not guarantee admission.");
  const status = `=IF(${control("invalid")},"請檢查紅色欄位、重複科目或等級。  Check highlighted subjects, grades and retakes.",IF(${READY},"成績已輸入。  Grades entered.","請先輸入成績。  Enter your grades to start."))`;
  band(sheet, "B26:D27", status, PEACH).format.wrapText = true;
  band(sheet, "F11:R11", "甲部選擇  Band A choices");
  note(sheet, "F12:K12", "輸入課程編號  Select or type a JUPAS code");
  note(sheet, "L12:M12", "百分比差距  Gap %");
  choice(sheet, "N12", PAIRS, NO);
  headers(sheet, 14, 6, ["編號\nCode", "院校\nSchool", "統計量\nMeasure", "公式\nBasis", "上四分位\nUQ", "參考值\nReference",
    "下四分位\nLQ", "比較分\nCompare", "入學分\n2027", "符合要求\nEligible", "學額\nQuota", "取錄\nOffers", "甲部競爭\nApps/offer"]);
  for (const [i, r] of PICK_ROWS.entries()) {
    const { idx, value, lookup, selected, ready } = picker(model.programmes.length, PICK_INDEX + i);
    put(sheet, "E" + r, "A" + (i + 1), { horizontalAlignment: "center", font: { ...FONT, color: BERRY, bold: true } });
    choice(sheet, "F" + r, codes(model.programmes.length));
    put(sheet, "G" + r, lookup("school"));
    put(sheet, "H" + r, lookup("stat"), { font: { ...FONT, color: MUTED } });
    put(sheet, "I" + r, lookup("year"));
    for (const [c, k, diff] of [["J", "uq", "gapUQ"], ["K", "central", "gapCentral"], ["L", "lq", "gapLQ"]]) {
      put(sheet, c + r, lookup(k, '"—"')).setNumberFormat("0.00");
      percentStyle(put(sheet, c + (r + 1), lookup(diff)), '$N$12="是 Yes"');
    }
    for (const [c, key] of [["M", "score"], ["N", "entry"]]) {
      put(sheet, c + r, lookup(key, '""', READY), { fill: c === "M" ? ROSE : PEACH, font: { ...FONT, bold: true } }).setNumberFormat(SCORE);
    }
    put(sheet, "O" + r, "=" + valid(ready, eligibleText(value("eligible"))));
    sheet.getRange("O" + r).conditionalFormats.addCustom(`O${r}="未符 No"`, WARNING);
    put(sheet, "P" + r, lookup("quota", '"—"'));
    put(sheet, "Q" + r, lookup("offers", '"—"'));
    put(sheet, "R" + r, lookup("ratio", '"—"')).setNumberFormat("0.00");
    put(sheet, `F${r + 1}:I${r + 1}`, `=IF(AND(F${r}<>"",${idx}=0),"請核對編號  Check code",IF(${idx}=0,"",${value("basis")}))`, { font: { ...FONT, color: MUTED } });
    put(sheet, `M${r + 1}:R${r + 1}`, selected(`IF(AND(${READY},${value("complete")}=0),"指定科目未齊  Incomplete score",IF(${value("shared")}<>"","合併學額  Shared quota",""))`));
    const title = note(sheet, `F${r + 2}:R${r + 2}`, selected(`${value("zh")}&"   "&${value("en")}`));
    title.format.borders = { bottom: { style: "thin", color: "#DDB8C8" } };
    sheet.getRange(`G${r}:R${r}`).format.horizontalAlignment = "center";
    sheet.getRange(`J${r + 1}:L${r + 1}`).format.horizontalAlignment = "center";
  }
  note(sheet, "F25:R25", "參考值優先採用中位數。  Reference uses the median, mean or expected score as marked. A dash means no published figure.");
  note(sheet, "F26:R26", "上、下四分位及取錄人數均屬 2026 年。甲部競爭 = 甲部申請數 ÷ 甲部取錄數。  Band A competition uses applications per offer.");
  // Entering results from multiple sittings is allowed. Warn without
  // dropping a grade or choosing a sitting for the applicant.
  const science = ["Biology", "Chemistry", "Physics"].map(s => {
    const members = SUBJECTS.filter(name => name === s || name === "Integrated Science" ||
      (name.startsWith("Combined Science:") && name.includes(s)));
    return members.map(name => `COUNTIF('Input'!$C$6:$C$9,${SUBJECTS.indexOf(name) + 1})`).join("+") + ">1";
  });
  const alert = `=IF(OR(${science.join(",")}),"理科重疊。請核對跨年度規則。  Overlapping sciences. HKMU rejects this combination. Check sitting rules.",` +
    `IF(COUNTIF('Input'!$E$6:$E$15,">0")>4,"超過四科選修科。請核對跨年度規則。  More than four electives. Check the rules for combining sittings.",""))`;
  note(sheet, "F27:R27", alert);
  sheet.getRange("F27:R27").conditionalFormats.addCustom('$F$27<>""', WARNING);
  note(sheet, "F44:R44", "更換科目後，請重新核對第 D 欄的重考標記。  After changing a subject, check its retake flag in column D.");
  band(sheet, "F28:R28", "查閱課程  Find a programme");
  note(sheet, "F29:R30", "在 All in One 查看選科、比重、重考扣分及面試。  Use All in One for individual subject contributions, requirements, retake rules and interviews.");
  note(sheet, "F31:R32", "選擇院校分頁或在 Reference Score Calculation 篩選所有課程。  Use a school tab or filter all courses on Reference Score Calculation.");
  note(sheet, "F33:R34", "請核對合併學額及面試安排。  Check the official sources for shared places and selection arrangements. Calculations work offline.");
  note(sheet, "F35:R36", "舊制考生可於第 22 行填寫通識成績。  Enter a previous Liberal Studies grade on row 22. At most one of CSD and LS can count.");
  note(sheet, "F37:R38", "分數概覽只包括中英數、甲類選修科及所選延伸數學。  The overview covers Chinese, English, Maths, Category A electives and optional M1/M2.");
  note(sheet, "F39:R40", '="資料版本  Data version   "&' + control("version"));
  note(sheet, "F24:R24", "丙類語文在第 19、23 至 25 行輸入。  Enter up to four languages on rows 19 and 23–25. Each programme applies its own limit.");
  setHeights(sheet, { 9: [1, 4], 31: [2, 7, 14, 30, 37],
    43: [15, 16, 17, 18, 19, 22, 23, 38, 39, 40, 41, 42], 62: [20, 21, 43, 44] });
}

function detail(sheet, model) {
  setup(sheet, [3, 18, 19, 15, 15, 15, 15, 15, 15, 15, 15, 14], 22, 55, "#B65938");
  heading(sheet, "B2:L2", "All in One   課程計分詳情");
  note(sheet, "B3:L3", "在 C8 選擇課程，留空則使用主頁 A1 選擇。  Choose a course in C8, or leave it blank to use your first Band A choice.");
  const { idx, value, lookup, ready, selected } = picker(model.programmes.length, DETAIL_INDEX);
  band(sheet, "B5:L5", "課程  Programme", PEACH);
  headers(sheet, 7, 2, ["主頁 Home", "另選課程\nOverride", "課程編號\nCode", "院校\nSchool", "公式\nBasis", "比較分\nCompare", "入學分\n2027", "符合要求\nEligible", "學額\nQuota", "取錄\nOffers", "甲部競爭\nApps/offer"]);
  put(sheet, "B8", "=" + input("B", PICK_INDEX));
  choice(sheet, "C8", codes(model.programmes.length));
  put(sheet, "D8", "=" + input("B", DETAIL_INDEX) + '&""');
  put(sheet, "E8", lookup("school"));
  put(sheet, "F8", lookup("year"));
  put(sheet, "G8", lookup("score", '""', READY), { fill: ROSE }).setNumberFormat(SCORE);
  put(sheet, "H8", lookup("entry", '""', READY), { fill: PEACH }).setNumberFormat(SCORE);
  put(sheet, "I8", "=" + valid(ready, eligibleText(value("eligible"))));
  put(sheet, "J8", lookup("quota", '"—"'));
  put(sheet, "K8", lookup("offers", '"—"'));
  put(sheet, "L8", lookup("ratio", '"—"')).setNumberFormat("0.00");
  sheet.getRange("B8:L8").format.horizontalAlignment = "center";
  note(sheet, "B9:L9", `=IF(AND(D8<>"",${idx}=0),"請核對編號  Check code",IF(${idx}=0,"",${value("zh")}))`);
  note(sheet, "B10:L10", lookup("en"));
  band(sheet, "B12:L12", "2026 收生參考  Admission benchmarks", PEACH);
  headers(sheet, 13, 2, ["上四分位 UQ", "參考值 Reference", "下四分位 LQ", "統計量\nMeasure", "差距 UQ", "差距 Ref.", "差距 LQ", "已公布平均\nMean", "面試時間\nInterview", "入學年度\nEntry", "基本要求\nPattern"]);
  for (const [c, key] of [["B", "uq"], ["C", "central"], ["D", "lq"], ["E", "stat"], ["I", "mean"], ["J", "interview"]]) {
    put(sheet, c + "14", lookup(key, '"—"'), { wrapText: true });
  }
  put(sheet, "K14", selected("2027"));
  const gates = together(addr("Gates", "I", 2), addr("Gates", "I", model.programmes.length + 1));
  put(sheet, "L14", "=" + valid(ready, `IF(INDEX(${gates},${idx}),"符合 Yes","未符 No")`));
  put(sheet, "L15", "=" + control("percent"), { font: { ...FONT, color: WHITE } }).setNumberFormat(";;;");
  for (const [c, key] of [["F", "gapUQ"], ["G", "gapCentral"], ["H", "gapLQ"]]) percentStyle(put(sheet, c + "14", lookup(key)), "$L$15=TRUE");
  sheet.getRange("B14:L14").format.horizontalAlignment = "center";
  note(sheet, "B15:K15", selected(`IF(AND(${READY},${value("complete")}=0),"指定科目未齊，不顯示差距。  Required subjects missing. No comparison.",${value("basis")})`));
  for (const [r, label, key] of [[16, "比較公式 Compare", "method"], [17, "入學公式 2027", "entryMethod"]]) {
    put(sheet, "B" + r, label, { wrapText: true });
    note(sheet, `C${r}:L${r}`, lookup(key));
  }
  band(sheet, "B19:E19", "科目與等級  Subjects", PEACH);
  band(sheet, "F19:H19", "比較分  Comparison");
  band(sheet, "I19:K19", "2027 入學分  Entry", PEACH);
  headers(sheet, 20, 2, ["科目", "Subject", "等級 Grade", "重考 Retake", "分數 Base", "比重 Weight", "計入 Points", "分數 Base", "比重 Weight", "計入 Points", ""]);
  const engine = engineRow(2);
  note(sheet, "B18:E18", "重考總分扣減  Overall retake deduction");
  for (const [area, column] of [["F18:H18", "D"], ["I18:K18", "E"]]) {
    const factors = together(engine.factor, engineRow(model.engineRows).factor);
    const rate = `1-INDEX(${factors},${input(column, DETAIL_INDEX)}-1)`;
    put(sheet, area, "=" + valid(ready, rate), { horizontalAlignment: "center" }).setNumberFormat("0.0%;-0.0%;–");
  }
  const result = (key, position, colIndex) => {
    const first = engine[key][position];
    const array = together(first, first.replace(/\$2$/, "$" + model.engineRows));
    return "=" + valid(`AND(${ready},${input("E", position + 2)}>0)`, `INDEX(${array},${input(colIndex, DETAIL_INDEX)}-1)`);
  };
  for (const [i, s] of SLOTS.entries()) {
    const r = 21 + i;
    const label = input("B", i + 2);
    note(sheet, `B${r}:C${r}`, "=" + label);
    put(sheet, "D" + r, "=" + input("D", i + 2) + '&""', { wrapText: true });
    put(sheet, "E" + r, `=IF(${input("G", i + 2)}=1,"是 Yes","")`);
    for (const [j, key] of ["base", "weight", "counted"].entries()) {
      for (const [start, column] of [[6, "D"], [9, "E"]]) {
        const cell = put(sheet, col(start + j) + r, result(key, i, column), { fill: i % 2 === 0 ? PALE : WHITE });
        cell.setNumberFormat("0.000;-0.000;–");
      }
    }
  }
  sheet.getRange("D21:K36").format.horizontalAlignment = "center";
  note(sheet, "B37:L37", "計入分數包括額外分、替代分及單科扣減。  Points include subject bonuses and penalties. Whole-score deductions apply to the sum.");
  band(sheet, "B38:L38", "入學要求  2027 entry requirements", PEACH);
  note(sheet, "B39:L39", "中文 / 英文 / 數學 / 公社  Chinese / English / Maths / CSD.  X = elective.  One subject can fill only one place.");
  for (const [row, key, label] of [[40, "requirement", "要求 Rules"], [41, "extra", "其他 Extra"], [42, "sitting", "重考 Retakes"],
    [43, "shared", "合併學額 Shared"], [44, "lsPolicy", "通識 LS"], [46, "status", "公布狀況 Status"], [47, "selection", "項目 Activities"],
    [48, "notes", "安排 Notes"], [49, "advisory", "須知 Check"]]) {
    put(sheet, "B" + row, label, { wrapText: true });
    note(sheet, `C${row}:L${row}`, lookup(key));
  }
  band(sheet, "B45:L45", "面試及遴選  Interviews and selection", PEACH);
  note(sheet, "B50:L50", "前後指放榜前後。院校可另行評分。  Before and after refer to the DSE results date. Institutions may assess these activities separately. Check the invitation for final details.");
  band(sheet, "B51:L51", "官方來源  Official sources", PEACH);
  for (const [row, key, label] of [[52, "jupas", "課程 Programme"], [53, "benchmark", "分數 Benchmark"],
    [54, "lsSource", "通識 LS"], [55, "selectionSources", "遴選 Selection"]]) {
    put(sheet, "B" + row, label, { wrapText: true });
    note(sheet, `C${row}:L${row}`, lookup(key));
  }
  setHeights(sheet, { 9: [1, 4, 6, 11], 32: [2, 7, 9, 10, 13, 14, 16, 17, 20, 37, 41, 43, 52, 53, 54],
    42: [50, ...Array.from({ length: SLOTS.length }, (_, i) => i + 21)], 68: [40, 42, 44, 48, 49], 100: [47, 55] });
}

export function renderFront(workbook, model) {
  homepage(workbook.worksheets.getItem("主頁"), model);
  detail(workbook.worksheets.getItem("All in One"), model);
}

const COURSE_COLUMNS = [
  ["code", "編號\nCode", 13], ["school", "院校\nSchool", 13], ["zh", "課程名稱\nProgramme", 45],
  ["year", "公式\nBasis", 12], ["score", "比較分\nCompare", 14], ["entry", "入學分\n2027", 14],
  ["eligible", "符合要求\nEligible", 15], ["central", "參考值\nReference", 14], ["stat", "統計量\nMeasure", 16],
  ["gapCentral", "差距\nGap", 14], ["lq", "下四分位\nLQ", 14], ["uq", "上四分位\nUQ", 14],
  ["quota", "學額\nQuota", 12], ["offers", "取錄\nOffers", 12], ["ratio", "甲部競爭\nApps/offer", 15],
  ["interview", "面試時間\nInterview", 18], ["en", "英文名稱\nEnglish programme name", 70],
  ["method", "比較公式\nComparison method", 50], ["entryMethod", "入學公式\n2027 method", 50], ["basis", "收生數據\nReference basis", 24],
];
const EXTRA_COLUMNS = [
  ["mean", "平均分\nMean", 15], ["median", "中位數\nMedian", 15], ["shared", "合併學額\nShared places", 40],
  ["status", "遴選資料\nSelection", 22], ["jupas", "課程來源\nJUPAS", 52], ["benchmark", "2026 分數來源\nPublished source", 52],
];

function lineCount(text, width) {
  return String(text ?? "").split("\n").reduce((sum, s) =>
    sum + Math.max(1, Math.ceil([...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2ff ? 2 : 1), 0) / (width * 0.86))), 0);
}

function writeCourseList(sheet, model, school) {
  const reference = !school;
  const columns = reference ? [...COURSE_COLUMNS, ...EXTRA_COLUMNS] : COURSE_COLUMNS;
  const records = model.programmes.map((p, i) => [p, i + 2]).filter(([p]) => !school || p.institution === school);
  const last = 5 + records.length;
  setup(sheet, columns.map(c => c[2]), 24, last, reference ? BERRY : "#B65B81");
  heading(sheet, "A2:G2", reference ? "所有課程  Programme comparison" : `${SCHOOLS[school]}   2027 課程  Programmes`);
  note(sheet, "A3:G3", "比較分與 2026 年收生數據的差距。  The gap uses the comparison score and the 2026 reference.");
  note(sheet, "H2:O2", "合併學額以 * 表示。  Shared quotas are marked *. Use All in One to see the related codes.");
  note(sheet, "H3:O3", "— 表示未有數據。  A dash means no published figure. Incomplete scores have no gap.");
  put(sheet, "P2", "=" + control("percent"), { font: { ...FONT, color: WHITE } }).setNumberFormat(";;;");
  put(sheet, "I4:J4", '=IF(P2,"差距百分比  Gap %","分數差距  Gap points")');
  headers(sheet, 5, 1, columns.map(c => c[1]));
  const rows = records.map(([p, row], i) => {
    const source = model.result.rows[row - 1];
    const value = k => source[Object.keys(RESULT_COL).indexOf(k)];
    const height = Math.max(3, ...columns.map(([k, , width]) => ["zh", "en", "method", "entryMethod", "shared", "basis"].includes(k)
      ? lineCount(value(k), width) : 1));
    sheet.getCell(i + 5, 0).format.rowHeight = height * 16 + 6;
    return columns.map(([key]) => {
      if (key === "eligible") return "=" + valid(READY, eligibleText(ref(key, row)));
      if (key === "score" || key === "entry") return "=" + valid(READY, ref(key, row));
      if (key === "quota" && p.quota_shared) return `=${ref(key, row)}&"*"`;
      if (key === "basis") return `=IF(AND(${READY},${ref("complete", row)}=0),"未齊 Incomplete",${ref(key, row)})`;
      if (value(key) == null) return ["shared", "benchmark", "interview"].includes(key) ? null : "—";
      return "=" + ref(key, row);
    });
  });
  sheet.getRangeByIndexes(5, 0, rows.length, columns.length).write(rows);
  sheet.getRange(`A6:${col(columns.length)}${last}`).format.wrapText = true;
  sheet.getRange(`D6:P${last}`).format.horizontalAlignment = "center";
  sheet.getRange(`E6:F${last}`).setNumberFormat(SCORE);
  sheet.getRange(`E6:E${last}`).format.fill = PALE;
  sheet.getRange(`F6:F${last}`).format.fill = PEACH;
  sheet.getRange(`G6:G${last}`).conditionalFormats.addCustom('G6="未符 No"', WARNING);
  sheet.getRange(`O6:O${last}`).setNumberFormat("0.00");
  percentStyle(sheet.getRange(`J6:J${last}`), "$P$2=TRUE");
  sheet.getRange(`J6:J${last}`).conditionalFormats.addCustom("AND(ISNUMBER(J6),J6<0)", { font: { color: BERRY } });
  setHeights(sheet, { 8: [1], 31: [2], 36: [5] });
  sheet.freezePanes.freezeRows(5);
  sheet.freezePanes.freezeColumns(2);
}

function offerStatistics(sheet, grid) {
  const widths = [15, 14, 12, 21, 13, 13, 13, 13, 13, 17, 13, 13, 13, 13, 13, 21];
  const n = grid.rows.length;
  setup(sheet, widths, 23, n, "#906179");
  sheet.getRangeByIndexes(0, 0, n, widths.length).write(grid.rows);
  headers(sheet, 1, 1, grid.rows[0]);
  sheet.getRange("A1").format.rowHeight = 38;
  sheet.getRange("D2:O" + n).setNumberFormat("#,##0");
  sheet.getRange("E2:E" + n).format.fill = PALE;
  sheet.getRange("K2:K" + n).format.fill = PEACH;
  sheet.getRange("P2:P" + n).setNumberFormat("0.00");
  sheet.freezePanes.freezeRows(1);
  sheet.freezePanes.freezeColumns(2);
}

function retakes(sheet, model) {
  const records = model.programmes.filter(p => p.retake || p.entry_retake);
  setup(sheet, [14, 15, 58, 58, 64], 22, records.length + 7, "#906179");
  heading(sheet, "A2:D2", "重考及合併成績  Retake rules");
  note(sheet, "A3:D3", "在主頁 D31 至 D48 標記重考科目。  Mark retaken subjects in the lower section of 主頁.");
  note(sheet, "A4:D4", "中大按公布範圍的最高扣減估算。  CUHK uses the upper end of the deduction range. Check which sittings you can combine.");
  headers(sheet, 6, 1, ["編號 Code", "院校 School", "比較分採用的規則  Comparison rules", "2027 入學規則  Entry rules", "2027 來源  Source"]);
  const rows = records.map((p, i) => {
    const policy = app.entryPolicy(p);
    const compare = p.scoring_basis_year === 2027 ? policy : p;
    const data = [p.jupas_code, SCHOOLS[p.institution], sittingText(compare), sittingText(policy), policy.retake?.source ?? ""];
    sheet.getCell(i + 6, 0).format.rowHeight = 16 * Math.max(3, ...data.slice(2).map(x => lineCount(x, 54))) + 8;
    return data;
  });
  sheet.getRangeByIndexes(6, 0, rows.length, 5).values = rows;
  sheet.getRangeByIndexes(6, 0, rows.length, 5).format.wrapText = true;
  sheet.getRange("D7:D" + (rows.length + 6)).format.fill = PALE;
  setHeights(sheet, { 8: [1, 5], 32: [2, 3, 4, 6] });
  sheet.freezePanes.freezeRows(6);
}

export const REFERENCE = "Reference Score Calculation";
export const FRONT = ["主頁", "All in One", REFERENCE, ...Object.values(SCHOOLS), "Retake 扣分", "Offer Statistics", "Offer History"];
export const printRange = name => ({
  "主頁": "A1:R48", "All in One": "A1:L55", "Retake 扣分": "A1:E11", "Offer Statistics": "A1:P11", "Offer History": "A1:P11",
})[name] ?? "A1:Q10";

export function renderLists(workbook, model) {
  const tab = name => workbook.worksheets.getItem(name);
  writeCourseList(tab(REFERENCE), model);
  for (const [id, name] of Object.entries(SCHOOLS)) writeCourseList(tab(name), model, id);
  retakes(tab("Retake 扣分"), model);
  for (const grid of [model.stats, model.history]) offerStatistics(tab(grid.sheet), grid);
}
