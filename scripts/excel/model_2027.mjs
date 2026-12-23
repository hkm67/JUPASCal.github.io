import { app, SCHOOLS } from "./app_2027.mjs";
import { addr, col, control, CONTROL_ROW, createInputs, createMenu, Grid, home, PolicyTable, READY, together } from "./tables_2027.mjs";
import { Eligibility } from "./eligibility_2027.mjs";
import { Scoring } from "./scoring_2027.mjs";

export const fields = [
  "code", "school", "zh", "en", "year", "score", "entry", "eligible", "complete", "scoreRow", "entryRow",
  "uq", "central", "lq", "stat", "quota", "offers", "ratio", "gapUQ", "gapCentral", "gapLQ", "method", "entryMethod",
  "requirement", "sitting", "selection", "notes", "advisory", "shared", "interview", "mean", "median",
  "available", "status", "jupas", "benchmark", "sources", "selectionSources", "changed", "extra", "basis",
  "offerRow", "lsPolicy", "lsSource",
];
export const RESULT_COL = Object.fromEntries(fields.map((k, i) => [k, col(i + 1)]));
export const ref = (key, row) => {
  if (!RESULT_COL[key]) throw new Error("Unknown programme field " + key);
  return addr("A123", RESULT_COL[key], row);
};
const own = (key, row) => RESULT_COL[key] + row;
const BENCHMARK_NAMES = { actual: "中位 Median", mean: "平均 Mean", expected: "預期 Expected", none: "—" };
const TIMING = { "pre-results": "放榜前 Before", "post-results": "放榜後 After", both: "前後 Both" };
const SELECTION = { verified: "已核對 Reviewed", unpublished: "待公布 Pending", review: "請確認 Check" };
const KIND = { interview: "面試 Interview", "written-test": "筆試 Written test", "aptitude-test": "能力測試 Aptitude test",
  portfolio: "作品集 Portfolio", audition: "試演 Audition", "physical-test": "體能測試 Fitness test",
  "practical-test": "實務試 Practical test", oea: "其他經歷 OEA" };

function selectionText(item) {
  const importance = item.salience === "required"
    ? (item.scored ? "必須並計分 Required and assessed" : "必須 Required")
    : item.scored ? "院校計分 Assessed" : item.salience === "weighty" ? "重要 Important" : null;
  return [KIND[item.type], importance, item.when, item.format].filter(Boolean).join("   ");
}

function poolText(pool) {
  const names = pool.subjects.map(s => {
    if (s === "Any" || s === "*") return "Any";
    if (s === "CategoryA") return "Cat A";
    return app.shortSubjectName(s).replace("Combined Science: ", "CS ");
  });
  return `${pool.count} × (${names.join(" / ")}) ≥ ${pool.grade}${pool.exclude_m1_m2 ? " (excl. M1/M2)" : ""}`;
}

function requirements(p) {
  const rule = app.entryRequirements(p);
  return [rule, ...rule.alternatives ?? []].map((pattern, i) => {
    const core = ["chi", "eng", "math", "csd"].map(k => pattern[k] ?? "–").join(" / ");
    const pools = [pattern.elect1, pattern.elect2].filter(Boolean).map(poolText);
    return (i ? "或 OR   " : "") + [core, ...pools].join("   +   ");
  }).join("\n");
}

function extraRequirements(p) {
  const extra = p.extra_eligibility;
  if (!extra) return null;
  return [extra.min_total && "2027 ≥ " + extra.min_total,
    extra.min_top_grade_count && `${extra.min_top_grade_count} × ${extra.top_grade ?? "5**"}`].filter(Boolean).join("   +   ");
}

export function sittingText(p) {
  const r = p.retake;
  if (!r) return null;
  const parts = [r.excludes_repeaters && "不接受重考 No repeaters", r.consideration, r.policy_en];
  if (r.penalty) parts.push(r.scope === "retake_subject" ? "重考科目扣 10%   10% off each counted retake"
    : `總分估算扣減 Estimated overall deduction   ${r.penalty}`);
  return parts.filter(Boolean).join("   ");
}

function buildStats(programmes) {
  const bands = ["Total", "Band A", "Band B", "Band C", "Band D", "Band E"];
  const headings = ["課程 Code", "院校 School", "年度 Year", "申請 Applications",
    ...bands.slice(1).map(b => "申請\n" + b), "取錄 Offers",
    ...bands.slice(1).map(b => "取錄\n" + b), "A 組競爭 Apps/offer"];
  const stats = new Grid("Offer Statistics", headings);
  const history = new Grid("Offer History", headings);
  for (const p of programmes) {
    // A missing 2026 statistic must never fall back to an older year, even
    // after filtering or sorting. Only this sheet feeds the comparison views.
    const byYear = new Map([[2026, new Map()]]);
    for (const record of p.offer_statistics ?? []) {
      const { Year: year, Type: type } = record;
      if (!Number.isInteger(year) || year > 2026 || !["Application", "Offer"].includes(type)) {
        throw new Error("Review unexpected offer records for " + p.jupas_code);
      }
      if (!byYear.has(year)) byYear.set(year, new Map());
      const records = byYear.get(year);
      if (records.has(type)) throw new Error("Duplicate offer records for " + p.jupas_code);
      records.set(type, record);
    }
    for (const [year, records] of [...byYear].sort(([a], [b]) => b - a)) {
      const grid = year === 2026 ? stats : history;
      const values = type => bands.map(key => records.get(type)?.[key] ?? null);
      const r = grid.next;
      grid.append(p.jupas_code, SCHOOLS[p.institution], year, ...values("Application"), ...values("Offer"),
        `=IF(AND(ISNUMBER(E${r}),K${r}>0),E${r}/K${r},"")`);
    }
  }
  return { stats, history };
}

function liberalStudiesText(p) {
  const ls = p.liberal_studies;
  if (!ls) return null;
  const notes = [];
  if (ls.accepts_for_csd) notes.push("取代公社 Replaces CSD ≥ " + ls.min_grade);
  if (ls.only_if_csd_not_taken) notes.push("只限未應考公社 Only if CSD was not taken");
  if (ls.score_as_csd) notes.push("按公社計分 Scored as CSD");
  else if (ls.counts_for_score) notes.push("可計分 Counts towards score");
  else notes.push("不計分 Excluded from score");
  if (ls.review_required) notes.push("請核對適用考期 Confirm with school");
  if (ls.note) notes.push(ls.note);
  return notes.join("   ");
}

function resultRow(p, r, calc, entry, eligible, last) {
  const year = p.scoring_basis_year;
  const benchmark = app.effectiveBenchmarks(p);
  const scores = app.benchmarks(p);
  const policy = app.entryPolicy(p);
  const info = p.non_academic ?? [];
  const interview = info.find(item => item.type === "interview");
  const records = (p.offer_statistics ?? []).some(o => o.Year === 2026 && o.Type === "Offer");
  const stats = letter => together(addr("Offer Statistics", letter, 2), addr("Offer Statistics", letter, last));
  const lookup = letter => `INDEX(${stats(letter)},${own("offerRow", r)})`;
  const delta = key => {
    const cell = own(key, r);
    return `=IF(AND(${READY},I${r}=1,F${r}>0,${cell}>0),(F${r}-${cell})/IF(${control("percent")},${cell},1),"")`;
  };
  const result = {
    code: p.jupas_code, school: SCHOOLS[p.institution], zh: p.name_zh, en: p.name_en, year,
    score: "=" + calc.score, entry: "=" + entry.score, eligible: "=" + eligible, complete: "=" + calc.complete,
    scoreRow: calc.row, entryRow: entry.row, uq: benchmark.uq, central: benchmark.median, lq: benchmark.lq,
    stat: BENCHMARK_NAMES[benchmark.source], quota: p.quota ?? p.quota_shared?.total ?? null,
    offerRow: `=MATCH(A${r},${stats("A")},0)`,
    offers: records ? "=" + lookup("J") : null,
    ratio: `=IF(ISNUMBER(${lookup("P")}),${lookup("P")},"—")`,
    lsPolicy: liberalStudiesText(policy), lsSource: policy.liberal_studies?.source,
    gapUQ: delta("uq"), gapCentral: delta("central"), gapLQ: delta("lq"),
    method: p["formula_" + year], entryMethod: p.formula_2027, requirement: requirements(p),
    sitting: sittingText(policy), selection: info.map(selectionText).join("\n"),
    notes: (p.selection_notes ?? []).join("   "), advisory: (p.review_flags ?? []).join("   "),
    shared: p.quota_shared?.codes.join(" / "), interview: interview ? TIMING[interview.timing] ?? "見詳情 Details"
      : p.selection_status === "verified" ? null : SELECTION[p.selection_status],
    mean: scores.mean, median: scores.median,
    available: p.benchmark_year ?? null, status: SELECTION[p.selection_status],
    jupas: p.jupas_url, benchmark: p.benchmark_source,
    sources: (p.evidence ?? []).join("\n"), selectionSources: (p.selection_sources ?? []).join("\n"),
    changed: Number(!!p.entry_score_differs), extra: extraRequirements(p),
    basis: p.formula_estimated ? "估算公式 Estimate" : p.benchmark_year == null ? "無往績 No reference"
      : year === 2027 ? "按 2027 重計 Recalculated" : "2026 收生數據 Admission data",
  };
  return fields.map(key => result[key] ?? null);
}

export const PICK_ROWS = [15, 18, 21];
export const PICK_INDEX = CONTROL_ROW.version + 2;
export const DETAIL_INDEX = PICK_INDEX + PICK_ROWS.length;

function addLookups(inputs, n) {
  const codes = together(ref("code", 2), ref("code", n + 1));
  const allInOne = addr("All in One", "C", 8);
  inputs.rows.push(["Choice", "Code", "Index", "Scoring row", "2027 row"]);
  const choices = [...PICK_ROWS.map(row => home("F", row) + '&""'),
    `IF(${allInOne}="",B${PICK_INDEX}&"",${allInOne})`];
  choices.forEach((expr, i) => {
    const r = inputs.next;
    const lookup = field => together(ref(field, 2), ref(field, n + 1));
    inputs.rows.push([i === 3 ? "Detail" : "A" + (i + 1), "=" + expr,
      `=IF(OR(B${r}="",LEN(B${r})<>6,ISNUMBER(FIND("*",B${r})),ISNUMBER(FIND("?",B${r}))),0,IF(ISNUMBER(MATCH(B${r},${codes},0)),MATCH(B${r},${codes},0),0))`,
      ...["scoreRow", "entryRow"].map(field => `=IF(C${r}=0,0,INDEX(${lookup(field)},C${r}))`)]);
  });
}

export function buildModel(programmes) {
  const points = new PolicyTable("Points", true);
  const weights = new PolicyTable("Weights", false);
  const scoring = new Scoring(points, weights);
  const admission = new Eligibility(points);
  const result = new Grid("A123", fields);
  const inputs = createInputs();
  const { stats, history } = buildStats(programmes);
  for (const p of programmes) {
    const comparison = scoring.add(p, app.scoringBasisYear(p));
    const entry = p.scoring_basis_year !== 2027 && (p.entry_score_differs || p.extra_eligibility)
      ? scoring.add(p, "2027") : comparison;
    const eligible = admission.add(p, entry.score);
    result.append(...resultRow(p, result.next, comparison, entry, eligible, programmes.length + 1));
  }
  addLookups(inputs, programmes.length);
  return {
    programmes, stats, history, result, inputs, menu: createMenu(programmes),
    tables: [points, weights, scoring.pools, scoring.hkust.dp, scoring.hkust.winners, scoring.engine,
      admission.patterns, admission.gates],
    engineRows: scoring.engine.rows.length,
  };
}
