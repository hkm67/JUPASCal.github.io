// Only include the validated reports passed by verification_report.mjs.
// The viewer is a local file with no network dependencies or student data.
import { readFileSync } from "node:fs";

const template = readFileSync(new URL("coverage.html", import.meta.url), "utf8");
const script = readFileSync(new URL("viewer.js", import.meta.url), "utf8");

function weightsFor(view) {
  const count = rows => [rows.filter(r => r.observed).length, rows.length];
  return {
    year: view.year,
    fixed: count(Object.values(view.weights)),
    pools: count(view.pools),
    positions: count(view.hkustSteps ?? []),
    missed: Object.entries(view.weights).filter(([, r]) => !r.observed)
      .map(([name, r]) => [name, r.reason]),
  };
}

export function renderCoverage({ cycle, version, data, profiles, boundaries, weights, academic, passed, missing = [] }) {
  const { programmes, ...summary } = profiles;
  const { admissions, sets, classes, cohort } = academic;
  const stats = {
    ...summary, cycle, version, passed, missing, boundaries: boundaries.summary,
    jupas: admissions && { checks: admissions.pairs + admissions.controls, cores: admissions.coreChecks },
    sets: sets && { checks: sets.pairs, profiles: sets.profiles },
    classes: classes?.summary,
    cohort: cohort?.summary,
  };
  const rows = data.map(p => {
    const code = p.jupas_code;
    const w = weights.programmes[code];
    const b = boundaries.programmes[code];
    const scores = p[`scores_${Number(cycle) - 1}`] ?? {};
    const benchmark = ["lq", "median", "uq", "mean"].some(key => Number.isFinite(scores[key]));
    return {
      code, name: p.name_en, zh: p.name_zh, school: p.institution, benchmark,
      ...(cycle === "2027" && {
        url: p.jupas_url, newCode: p.is_new,
        reference: benchmark ? { scores, year: p.scoring_basis_year,
          formula: p[`formula_${p.scoring_basis_year}`], url: p.benchmark_source } : null,
        selectionSources: p.selection_status === "review" ? p.selection_sources : undefined,
      }),
      formula: p[`formula_${cycle}`], other: p.entry_score_differs ?? false,
      selection: p.selection_status, notes: p.selection_status === "review" ? p.selection_notes : undefined,
      flags: [...(p.review_flags ?? []), p.benchmark_note].filter(Boolean),
      sample: programmes[code], status: b.status, patterns: b.patterns, examples: b.independent,
      source: admissions?.programmes[code],
      classes: classes?.programmes[code]?.eligibilityChecks,
      cohort: cohort?.programmes[code],
      weights: [w, w.entry].filter(Boolean).map(weightsFor),
    };
  }).sort((a, b) => a.code.localeCompare(b.code, "en"));
  const payload = JSON.stringify({ stats, rows }).replaceAll("<", "\\u003c");
  return template.replace("{{script}}", () => script).replace("{{payload}}", () => payload);
}
