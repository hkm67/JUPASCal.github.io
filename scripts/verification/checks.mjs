// Validate saved reports again before presenting counts in either format.
// A matching source fingerprint alone does not imply the file is complete.
const count = n => Number.isSafeInteger(n) && n >= 0;
const sum = values => values.reduce((a, b) => a + b, 0);

export function checkSamples(report, suite, codes) {
  const { profiles, groups, distinctByGroup, distinctProfiles, seeds, failed, gaps, differences, programmes } = report;
  const groupsUsed = Object.keys(groups);
  const distinct = Object.values(distinctByGroup);
  if (report.suite !== suite || !count(profiles) || !profiles || report.pairs !== profiles * codes.length ||
      !seeds.length || !seeds.every(count) || new Set(seeds).size !== seeds.length ||
      profiles % seeds.length || !failed.every(seed => seeds.includes(seed)) ||
      !groupsUsed.length || groupsUsed.length !== distinct.length || !distinct.every(count) ||
      !groupsUsed.every(k => count(groups[k]) && distinctByGroup[k] > 0 && distinctByGroup[k] <= groups[k]) ||
      sum(Object.values(groups)) !== profiles || !count(distinctProfiles) ||
      distinctProfiles < Math.max(...distinct) || distinctProfiles > sum(distinct)) {
    throw new Error("Inconsistent sample counts");
  }
  const missing = new Set(gaps);
  const complete = codes.every(code => {
    const row = programmes[code];
    return row && [row.eligible, row.ineligible, row.differences].every(count) &&
      row.eligible + row.ineligible === profiles && row.differences <= profiles &&
      missing.has(code) === (!row.eligible || !row.ineligible);
  });
  if (!complete || missing.size !== gaps.length || !gaps.every(code => codes.includes(code)) ||
      differences !== sum(codes.map(code => programmes[code].differences)) ||
      report.pass !== (!failed.length && !differences && !gaps.length)) {
    throw new Error("Inconsistent programme outcomes");
  }
}

export function checkCohort(report, codes) {
  const { summary, programmes } = report;
  const rows = Object.values(programmes);
  const keys = ["checked", "rounded", "twc"];
  const complete = codes.every(code => {
    const r = programmes[code];
    return r && keys.every(k => count(r[k])) && r.checked > 0 && r.checked <= summary.profiles &&
      r.twc + r.rounded <= r.checked && (!r.rounded || code === "JS6884") &&
      (!r.twc || /^JSST0[2-8]$/.test(code));
  });
  if (!complete || summary.profiles !== 601 || summary.programmes !== codes.length ||
      rows.length !== codes.length || !keys.every(k => summary[k] === sum(rows.map(r => r[k])))) {
    throw new Error("Incomplete comparison of 2026 scores");
  }
}

export function missingSweeps(academic, cycle) {
  const commands = { sets: "subjects:" + cycle, classes: "thresholds:" + cycle,
    admissions: "jupas:" + cycle, cohort: "cohort:2026" };
  return Object.entries(commands).filter(([key]) => !academic[key]).map(([, task]) => "npm run audit:" + task);
}
