import type { AdmissionScores, FormulaYear, MinRequirements, Programme } from "../types/jupas";

// Year roles follow each row. Tests, saved data and the two builds may load
// different cycles in the same process. Never infer one year from a score value.
export function entryYear(p: Programme): "2026" | "2027" {
  return p.admission_year === 2027 || p.min_requirements_2027 ? "2027" : "2026";
}

export function cohortYear(p: Programme): "2025" | "2026" {
  return entryYear(p) === "2027" ? "2026" : "2025";
}

export function benchmarks(p: Programme): AdmissionScores {
  const scores = p[`scores_${cohortYear(p)}`] ?? {};
  return p.comparison_mean_only ? { mean: scores.mean } : scores;
}

export function entryRequirements(p: Programme): MinRequirements {
  const req = p[`min_requirements_${entryYear(p)}`];
  if (!req) throw new Error(`Missing entry requirements for ${p.jupas_code}`);
  return req;
}

// Comparison and current-entry calculations may have different admission
// policies, caps, conversions, or weightings. Keep the source record immutable.
const entryCache = new WeakMap<Programme, Programme>();
export function entryPolicy(p: Programme): Programme {
  // Some 2026 programmes changed compulsory subjects, ApL lists or language scoring.
  // Keep the comparison on the 2025 policy when looking up entry rules.
  if (entryYear(p) === "2026" && !p.entry_constraints &&
    p.entry_apl_policy === undefined && p.entry_category_c_policy === undefined) return p;
  const cached = entryCache.get(p);
  if (cached) return cached;
  const view = { ...p };
  for (const key of ["score_conversion_table", "hkust_formula_steps", "default_weight",
    "apl_policy", "apl_max", "apl_min_level", "apl_bonus_only", "apl_advisory_only",
    "category_c_policy", "category_c_max", "category_c_eligibility_levels", "retake", "allow_m1_m2"] as const) {
    const property = `entry_${key}`;
    if (Object.hasOwn(p, property)) Object.assign(view, { [key]: Reflect.get(p, property) });
  }
  view.calculation_constraints = p.entry_constraints ?? p.calculation_constraints;
  entryCache.set(p, view);
  entryCache.set(view, view);
  return view;
}

// Programmes whose SCORING runs on the 2026 weighting because their 2025
// benchmarks are already on that basis: the institution republished
// recalculated scores (CityU across the board, CUHK JS4725), or the benchmark
// was rebuilt onto the new weighting (HKBU introduced-weighting programmes,
// CUHK grade-profile simulations, HKUST Engineering's official simulated
// scores). Everything else scores on true 2025 logic per the Year-Labeling
// Rule. UI year labels ("Calculated based on {year} formula", "Method
// ({year})") read this so they state the basis actually used.
const BASES_2026 = new Set([
  "cityu_2026_recalculated",
  "cuhk_2026_recalculated",
  "cuhk_2026_simulated",
  "eduhk_2026_recalculated",
  "hkbu_2026_simulated",
]);

export function scoringBasisYear(programme: Programme): FormulaYear {
  if (entryYear(programme) === "2027") return programme.scoring_basis_year === 2027 ? "2027" : "2026";
  if (BASES_2026.has(programme.score_basis ?? "")) return "2026";
  // HKUST Engineering benchmarks are HKUST's own simulated 2026-formula
  // scores, and the single formula recipe in our data is the 2026 one.
  if (programme.institution === "HKUST" && programme.faculty === "School of Engineering") return "2026";
  return "2025";
}
