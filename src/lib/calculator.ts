import type {
  CalculationResult,
  CandidateScore,
  Constraint,
  EligibilityDetail,
  EligibilityResult,
  FormulaYear,
  MinRequirements,
  Programme,
  RequirementPool,
  StudentGrades,
} from "../types/jupas";
import { acceptsCategoryC, categoryCBasePoints, categoryCCanSatisfyElective, isCategoryCGrade, isCategoryCSubject } from "./categoryC";
import { categoryBAccepted, categoryBAdvisory, categoryBBasePoints, categoryBCanSatisfyElective, isCategoryBSubject } from "./categoryB";
import {
  canonicalSubject, courseIdentity, normalizeSubjectKey, CAT_A_SUBJECTS, CAT_B_SUBJECTS, CAT_C_SUBJECTS, CORE_SUBJECTS,
  CSD_SUBJECT, DSE_GRADES, LS_SUBJECT, M1_SUBJECT, M2_SUBJECT, M12_SUBJECT, SUBJECT_EXPANSIONS,
} from "./subjects";
import { cuhkWorstCaseFactor, HKU_RETAKE_RATE } from "./retake";

import { benchmarks, entryPolicy, entryYear, scoringBasisYear } from "./scoreBasis";
import { selectHkust } from "./hkust";

const isModule = (subject: string) => subject === M12_SUBJECT || subject === M1_SUBJECT || subject === M2_SUBJECT;
const CAT_A_SET = new Set(CAT_A_SUBJECTS);
const SUBJECT_ORDER = new Map([
  ...CORE_SUBJECTS, LS_SUBJECT, M1_SUBJECT, M2_SUBJECT, M12_SUBJECT, ...CAT_A_SUBJECTS, ...CAT_B_SUBJECTS, ...CAT_C_SUBJECTS,
].map((subject, index) => [subject, index]));

function bySubjectOrder(a: CandidateScore, b: CandidateScore) {
  const rank = (subject: string) => SUBJECT_ORDER.get(canonicalSubject(subject)) ?? SUBJECT_ORDER.size;
  return rank(a.subject) - rank(b.subject) || a.subject.localeCompare(b.subject, "en");
}

// UI/slot bookkeeping keys whose value is a subject name, not a DSE grade:
// `elective-1..4:subject`, `cat-c:subject`, `cat-b:subject`, `m12:module`. These
// (and ONLY these) must be dropped before scoring — a broad "contains a colon"
// skip also swallows real subjects whose names contain a colon (Category C
// languages, Combined Science). Kept in sync with dataWorker.ts's visibleGrades().
export const SLOT_BOOKKEEPING_KEY = /^(?:elective-[1-4]|cat-b(?:-2)?|cat-c(?:-[2-4])?):subject$|^m12:module$/;

export { normalizeSubjectKey } from "./subjects";

// Does a candidate subject satisfy a pool of accepted subjects? Both sides are
// resolved to canonical names first (via the shared registry), so an alias or
// variant spelling still matches even if one ever slips past the data pipeline.
// A candidate that stands for a family (e.g. "… Module 1 or 2") also matches
// when the pool lists any family member ("… Module 1" / "… Module 2").
export function includesM12Aware(subjects: string[] = [], candidate: string) {
  const cand = canonicalSubject(candidate);
  const pool = subjects.map(canonicalSubject);
  if (pool.includes(cand)) return true;
  // Family-aware in BOTH directions: a generic candidate ("… Module 1 or 2")
  // matches a pool listing a specific member, AND a specific candidate
  // ("… Module 1") matches a pool listing the generic family.
  const members = SUBJECT_EXPANSIONS[cand];
  if (members && members.some((m) => pool.includes(m))) return true;
  return pool.some((p) => SUBJECT_EXPANSIONS[p]?.includes(cand));
}

// The programme's most common subject weight — the "standard elective" weight on
// this programme's scale (1 for most institutions; 7 for PolyU's uniform ×7 model).
// Used as the default multiplier for a subject not explicitly listed (ApL).
export function modalWeight(values: number[]): number {
  const counts = new Map<number, number>();
  for (const w of values) counts.set(w, (counts.get(w) ?? 0) + 1);
  let best = 1;
  let bestCount = 0;
  for (const [w, c] of counts) {
    if (c > bestCount) {
      best = w;
      bestCount = c;
    }
  }
  return best;
}

// Pre-2024 Liberal Studies has two distinct uses. A programme may recognise
// the result for the core minimum without awarding any points for it.
export function liberalStudiesPass(programme: Programme, grade: string): boolean {
  const policy = programme.liberal_studies;
  const rank = DSE_GRADES.indexOf(grade);
  return !!policy?.accepts_for_csd && rank > 0 && grade !== "U" && rank <= DSE_GRADES.indexOf(policy.min_grade);
}

export function liberalStudiesPoints(programme: Programme, grade: string): number {
  const policy = programme.liberal_studies;
  if (!policy || !grade || grade === "U" || !DSE_GRADES.includes(grade)) return 0;
  const scale = programme.score_conversion_table.category_a;
  if (policy.score_as_csd) return liberalStudiesPass(programme, grade) ? scale?.A ?? 0 : 0;
  return policy.counts_for_score ? scale?.[grade] ?? 0 : 0;
}

export function calculateScore(
  studentGrades: StudentGrades,
  programme: Programme,
  year: FormulaYear = programme?.admission_year === 2027 ? scoringBasisYear(programme) : "2025",
  // Canonical names of subjects the student RETOOK (HKDSE repeater). Drives the
  // retake penalty at the end — empty/undefined means "not a retaker", no penalty.
  retakenSubjects: string[] = [],
): CalculationResult {
  if (!programme?.score_conversion_table) {
    return { totalScore: 0, selected: [], allCandidates: [], score_type: "actual" };
  }

  const current = entryYear(programme) === "2027";
  // Excel rounds halves up. An exact decimal such as 62.25 × 0.95
  // can land just below the midpoint as a binary floating-point number.
  const round = (value: number) => current ? Math.round((value + 1e-10) * 1000) / 1000 : Number(value.toFixed(3));
  if (year === entryYear(programme)) programme = entryPolicy(programme);
  const rawWeights = programme[`subject_weights_${year}`] || {};
  const weights: Record<string, number> = {};
  for (const [key, value] of Object.entries(rawWeights)) {
    weights[normalizeSubjectKey(key)] = value;
  }

  const bestOfPools = (programme[`best_of_weights_${year}`] || []).map((pool) => ({
    ...pool,
    subjects: pool.subjects.map(normalizeSubjectKey),
  }));
  const constraints = programme.calculation_constraints || [];
  const halfReplaceConstraint = constraints.find((constraint) => constraint.type === "m1m2_half_replacement");
  const convTable = programme.score_conversion_table.category_a || {};
  const csd = studentGrades[CSD_SUBJECT];
  const ls = studentGrades[LS_SUBJECT];
  const lsPoints = current && ls && !(csd && programme.liberal_studies?.only_if_csd_not_taken)
    ? liberalStudiesPoints(programme, ls) : 0;
  const preferLS = lsPoints > (csd === "A" || csd === "Attained" ? convTable.A ?? 0 : 0);
  const catCTable = programme.score_conversion_table.category_c || {};
  // Weight for an elective NOT explicitly listed in the weights map — an Applied
  // Learning (Cat B) subject, or a Category C Other Language on a programme that
  // doesn't single that language out. Treat it as a STANDARD elective. Two shapes:
  //   • DENSE (PolyU): every Cat-A subject is listed on a uniform scale (×5/7/10),
  //     so an unlisted elective has no natural ×1 default. ApL takes the modal
  //     (standard-elective) weight; a Cat-C Other Language takes the BASE (lowest)
  //     tier — PolyU weights languages at its base elective weight (a Japanese N1
  //     was wrongly scoring ×1 instead of ×5). Where PolyU DOES single out a
  //     language, unify parses that explicit weight in and the lookup above wins.
  //   • SPARSE (CityU/LingU/HKUST/CUHK/HKU): only specially-weighted subjects are
  //     listed; any unlisted elective (ApL or Cat-C) defaults to ×1.
  // Both defaults derive from the Cat-A weights ONLY, so parsed Cat-C/ApL keys in
  // the map never skew them.
  const catAWeights = CAT_A_SUBJECTS.filter((subject) => subject in weights).map((subject) => weights[subject]);
  const denseWeightMap = catAWeights.length >= CAT_A_SET.size * 0.6;
  const aplDefaultWeight = denseWeightMap ? modalWeight(catAWeights) : 1;
  const catCDefaultWeight = denseWeightMap ? Math.min(...catAWeights) : 1;
  const candidates: CandidateScore[] = [];

  for (const [subject, inputGrade] of Object.entries(studentGrades)) {
    const grade = subject === CSD_SUBJECT && inputGrade === "Attained" ? "A" : inputGrade;
    if (!grade || grade === "U") continue;
    // Skip non-grade UI/slot POINTER keys (`elective-N:subject`, `cat-c:subject`,
    // `cat-b:subject`, `m12:module`) — their value is a subject name, not a DSE
    // grade. Match the specific slot patterns, NOT any colon: legitimate subject
    // names DO contain colons (Category C languages "Japanese: …", Combined
    // Science "…: Biology + Chemistry"), and a broad colon skip silently dropped
    // them from scoring + eligibility.
    if (SLOT_BOOKKEEPING_KEY.test(subject)) continue;
    // A zero-point CSD placeholder can fill a graded position or show up
    // as the sixth subject. Only programmes awarding CSD points can use it.
    if (subject === CSD_SUBJECT && (!convTable.A || preferLS || grade !== "A")) continue;
    if (subject === LS_SUBJECT && !preferLS) continue;
    if (current && (!SUBJECT_ORDER.has(subject) || (programme.allow_m1_m2 === false && isModule(subject)))) continue;
    // Programmes that ignore Category C (Other Languages) entirely — the
    // language never enters their score (e.g. HKBU JS2120 "不計日文").
    if (isCategoryCSubject(subject) && !acceptsCategoryC(programme)) continue;
    // Applied Learning (Cat B): only scored when the programme considers it.
    if (isCategoryBSubject(subject) && !categoryBAccepted(programme, subject)) continue;
    const basePoints = subject === LS_SUBJECT ? lsPoints : isCategoryCSubject(subject)
      ? categoryCBasePoints(programme, subject, grade, catCTable) ?? 0
      : isCategoryBSubject(subject)
        ? categoryBBasePoints(programme, subject, grade) ?? 0
        : convTable[grade] ?? 0;
    if (current && basePoints <= 0) continue;
    let multiplier = weights[subject] ?? programme.default_weight
      ?? (isCategoryBSubject(subject) ? aplDefaultWeight
        : isCategoryCSubject(subject) ? catCDefaultWeight : 1);
    if (subject === "Mathematics Extended Part (Module 1 or 2)") {
      multiplier = weights["Mathematics Extended Part (Module 1)"] || weights["Mathematics Extended Part (Module 2)"] || programme.default_weight || 1;
    }
    candidates.push({
      subject,
      grade,
      basePoints,
      multiplier,
      weightedScore: basePoints * multiplier,
      isCompulsory: false,
      isBestOfPool: false,
      used: false,
      isBonus: false,
    });
  }

  const ustBonusConstraint = constraints.find((constraint) => constraint.type === "hkust_weighted_best");
  // Stable sorts and pool searches retain this order on equal contributions.
  // HKU applies deductions after selection, so retake flags must not break ties.
  if (current || ustBonusConstraint || programme.retake?.scope === "retake_subject") candidates.sort(bySubjectOrder);
  if (current || ustBonusConstraint) {
    // Both titles of a renamed course may occur in an imported profile.
    // Keep its better result before allocating positional weights or bonuses.
    const gradedApL = candidates.filter(c => isCategoryBSubject(c.subject));
    if (gradedApL.length > 1) {
      const seen = new Set<string>();
      for (const c of gradedApL.sort((a, b) => b.basePoints - a.basePoints)) {
        const key = courseIdentity(c.subject);
        if (seen.has(key)) candidates.splice(candidates.indexOf(c), 1);
        seen.add(key);
      }
    }
    if (candidates.some(c => isModule(c.subject))) {
      const modules = candidates.filter(c => isModule(c.subject))
        .sort((a, b) => b.weightedScore - a.weightedScore);
      for (const module of modules.slice(1)) candidates.splice(candidates.indexOf(module), 1);
    }
  }
  if (ustBonusConstraint) {
    if (!programme.hkust_formula_steps?.length) throw new Error("Missing HKUST formula for " + programme.jupas_code);
    const apl = candidates.filter(c => isCategoryBSubject(c.subject)).sort((a, b) => b.basePoints - a.basePoints);
    for (const extra of apl.slice(1)) candidates.splice(candidates.indexOf(extra), 1);
    // The HKUST recipe runs before the generic category caps. Only the
    // best language can occupy a scored slot or earn the unused bonus.
    const languages = candidates.filter(c => isCategoryCSubject(c.subject)).sort((a, b) => b.basePoints - a.basePoints);
    for (const extra of languages.slice(1)) candidates.splice(candidates.indexOf(extra), 1);
    const unscoredApL = !apl.length && Object.entries(studentGrades).some(([s, g]) =>
      isCategoryBSubject(s) && g && g !== "U");
    const selected = selectHkust(programme.hkust_formula_steps, candidates, ustBonusConstraint,
      candidates.length + Number(unscoredApL));
    return {
      totalScore: round(selected.reduce((sum, c) => sum + c.weightedScore, 0)),
      formula: programme[`formula_${year}`], selected, allCandidates: candidates, score_type: "actual",
    };
  }

  // Pools are POSITIONAL: they apply in data order and CONSUME their picks — a
  // candidate claimed by an earlier pool cannot fill a later pool's slot (CityU
  // JS1050-53 "x2.5 in 1st Elective / x1.5 in 2nd Elective": the science that
  // took the x2.5 first-elective slot must not also eat the x1.5 second-elective
  // slot). Pools sharing a `slot` tag compete for ONE position: once a pool
  // claims a candidate for that slot, later pools with the same tag are skipped
  // (JS1053's 2nd elective is x2.5 for Econ/BAFS OR x1.5 for the science list,
  // never both). All other multi-pool programmes have disjoint untagged pools,
  // for which claiming is a no-op.
  const poolClaimed = new Set<CandidateScore>();
  const claimedSlots = new Set<string>();
  for (const pool of bestOfPools) {
    if (pool.slot && claimedSlots.has(pool.slot)) continue;
    const poolCandidates = candidates
      .filter((candidate) => !poolClaimed.has(candidate) && includesM12Aware(pool.subjects, candidate.subject))
      .sort((a, b) => b.weightedScore - a.weightedScore);
    for (let index = 0; index < Math.min(pool.count, poolCandidates.length); index++) {
      const candidate = poolCandidates[index];
      poolClaimed.add(candidate);
      if (pool.slot) claimedSlots.add(pool.slot);
      if (pool.weight > candidate.multiplier) {
        candidate.multiplier = pool.weight;
        candidate.weightedScore = candidate.basePoints * candidate.multiplier;
        candidate.isBestOfPool = true;
      }
    }
  }

  // Category B (Applied Learning): at most apl_max ApL subjects may count toward
  // the score (default 1; HKMU/SSSDP allow 2) — keep the highest-scoring ones,
  // exclude the rest from selection.
  const aplMax = programme.apl_max ?? 1;
  const aplCandidates = candidates
    .filter((candidate) => isCategoryBSubject(candidate.subject))
    .sort((a, b) => b.weightedScore - a.weightedScore);
  for (let i = aplMax; i < aplCandidates.length; i++) aplCandidates[i].used = true;

  if (current || constraints.some(c => c.type === "best_of_math_extended_or_category_c")) {
    function cap(match: (s: string) => boolean, limit: number) {
      const items = candidates.filter(c => !c.used && match(c.subject))
        .sort((a, b) => b.weightedScore - a.weightedScore);
      for (let i = limit; i < items.length; i++) items[i].used = true;
    }
    cap(isCategoryCSubject, programme.category_c_max ?? 1);
    for (const c of constraints) {
      if (c.type === "max_category_b_c") {
        cap(s => isCategoryBSubject(s) || isCategoryCSubject(s), c.limit ?? 1);
      }
      if (c.type === "best_of_math_extended_or_category_c") {
        cap(s => isModule(s) || isCategoryCSubject(s), 1);
      }
      if (c.type === "round_contributions") {
        const scale = 10 ** Number(c.digits ?? 2);
        for (const subject of candidates) subject.weightedScore = Math.round((subject.weightedScore + Number.EPSILON) * scale) / scale;
      }
    }
  }
  const maxWeightedConstraint = constraints.find((constraint) => constraint.type === "max_weighted_subjects");
  if (maxWeightedConstraint) {
    // At the same multiplier keep the larger contribution under the cap.
    candidates.sort(maxWeightedConstraint.order === "weighted_score"
      ? (a, b) => b.weightedScore - a.weightedScore || b.multiplier - a.multiplier || b.basePoints - a.basePoints
      : (a, b) => b.multiplier - a.multiplier || b.weightedScore - a.weightedScore);
    let weightedCount = 0;
    for (const candidate of candidates) {
      if (!candidate.used && candidate.multiplier > 1) {
        if (weightedCount < Number(maxWeightedConstraint.limit || 0)) {
          weightedCount++;
        } else {
          candidate.multiplier = 1;
          candidate.weightedScore = candidate.basePoints;
          candidate.isBestOfPool = false;
        }
      }
    }
  }

  const compulsoryConstraint = constraints.find((constraint) => constraint.type === "compulsory_subjects");
  if (compulsoryConstraint?.subjects) {
    for (const candidate of candidates) {
      candidate.isCompulsory = includesM12Aware(compulsoryConstraint.subjects,
        candidate.subject === LS_SUBJECT ? CSD_SUBJECT : candidate.subject);
    }
  }

  const compulsoryPools = constraints.filter((constraint) => constraint.type === "compulsory_subject_pool");
  const selectedSubjects: CandidateScore[] = [];
  let totalScore = 0;
  let targetCount = getTargetCount(programme, year, constraints);
  // Slots a `reserve` pool held empty (applicant lacks the required subject) —
  // tracked at function scope so the bonus gates below still see the full base.
  let reservedSlots = 0;

  const bonus6 = getBonusConstraint(constraints, "bonus_6th");
  // PolyU checks the converted level score for the sixth subject. This
  // includes recognised Applied Learning and Other Language grades.
  const qualifies = (c: CandidateScore) => c.basePoints >= 3;
  for (const candidate of candidates.filter((candidate) => candidate.isCompulsory)) {
    candidate.used = true;
    selectedSubjects.push(candidate);
    totalScore += candidate.weightedScore;
  }

  for (const pool of compulsoryPools) {
    const poolCandidates = candidates
      .filter((candidate) => !candidate.used && includesM12Aware(pool.subjects || [], candidate.subject))
      .sort((a, b) => b.weightedScore - a.weightedScore);
    let filled = 0;
    for (let index = 0; index < Math.min(Number(pool.count || 0), poolCandidates.length); index++) {
      if (selectedSubjects.length >= targetCount) break;
      const candidate = poolCandidates[index];
      candidate.used = true;
      selectedSubjects.push(candidate);
      totalScore += candidate.weightedScore;
      filled += 1;
    }
    // A `reserve` pool HOLDS its unfilled slot(s) at 0 rather than backfilling
    // with another subject — matches how the formula reserves e.g. the M1/M2
    // slot for an applicant who lacks the required M1/M2 (a Flexible-Admission
    // reference score). Only flagged pools reserve; the rest still backfill.
    if ((pool as { reserve?: boolean }).reserve) {
      const shortfall = Number(pool.count || 0) - filled;
      if (shortfall > 0) { targetCount -= shortfall; reservedSlots += shortfall; }
    }
  }

  // When a programme uses the M1/M2 half-replacement rule (CUHK medicine, Note 4),
  // M1/M2 is NOT an elective subject — it must NOT be picked as one of the "Best N"
  // here, so it stays unused for the half-replacement step below (where it can only
  // upgrade the worst subject by half its value).
  const m1m2NotElective = Boolean(halfReplaceConstraint);
  const isExtendedMath = (subject: string) =>
    subject.includes("Module 1") || subject.includes("Module 2") || subject === "Mathematics Extended Part (Module 1 or 2)";
  // With equal weighted scores, leave the better sixth-subject bonus
  // available (Level 3+ for PolyU).
  const remainingPotentials = candidates.filter((candidate) => !candidate.used).sort((a, b) =>
    b.weightedScore - a.weightedScore ||
    (bonus6?.polyu_style ? Number(qualifies(a)) - Number(qualifies(b)) : 0)
  );
  for (const candidate of remainingPotentials) {
    if (selectedSubjects.length >= targetCount) break;
    if (m1m2NotElective && isExtendedMath(candidate.subject)) continue;
    const mathConstraint = constraints.find((constraint) => constraint.type === "maths_m1m2_as_one");
    if (mathConstraint && candidate.subject.includes("Mathematics") && selectedSubjects.some((subject) => subject.subject.includes("Mathematics"))) {
      continue;
    }
    candidate.used = true;
    selectedSubjects.push(candidate);
    totalScore += candidate.weightedScore;
  }

  let bonusCandidates = candidates.filter((candidate) => !candidate.used).sort((a, b) => b.weightedScore - a.weightedScore);
  // A reserved (unfilled) slot still counts toward the base for the bonus gate —
  // the "Nth-best" bonus applies once the base slots are accounted for, held or not.
  if (bonus6 && selectedSubjects.length + reservedSlots === 5) {
    let eligible = bonusCandidates;
    if (bonus6.polyu_style) {
      eligible = eligible.filter(qualifies);
    }
    const bonusSubject = eligible[0];
    if (bonusSubject) {
      const bonusPoints = bonusSubject.weightedScore * Number(bonus6.multiplier || 0);
      totalScore += bonusPoints;
      bonusSubject.used = true;
      bonusSubject.isBonus = true;
      bonusSubject.weightedScore = bonusPoints;
      bonusSubject.bonusValue = `+${bonus6.multiplier}x`;
      selectedSubjects.push(bonusSubject);
      bonusCandidates = bonusCandidates.filter((candidate) => candidate !== bonusSubject);
    }
  }

  const bonus7 = getBonusConstraint(constraints, "bonus_7th");
  if (bonus7 && selectedSubjects.length + reservedSlots === 6) {
    const bonusSubject = bonusCandidates[0];
    if (bonusSubject) {
      const bonusPoints = bonusSubject.weightedScore * Number(bonus7.multiplier || 0);
      totalScore += bonusPoints;
      bonusSubject.used = true;
      bonusSubject.isBonus = true;
      bonusSubject.weightedScore = bonusPoints;
      bonusSubject.bonusValue = `+${bonus7.multiplier}x`;
      selectedSubjects.push(bonusSubject);
    }
  }

  if (halfReplaceConstraint) {
    const unusedM12 = candidates
      .filter((candidate) => !candidate.used && (candidate.subject.includes("Module 1") || candidate.subject.includes("Module 2") || candidate.subject === "Mathematics Extended Part (Module 1 or 2)"))
      .sort((a, b) => b.weightedScore - a.weightedScore)[0];
    if (unusedM12 && selectedSubjects.length === 5 && !reservedSlots) {
      // CUHK Medicine's FAQ has a distinct 3C + 2X case. M1/M2 fills
      // the vacant sixth position at half value without reducing another.
      unusedM12.weightedScore /= 2;
      unusedM12.used = true;
      unusedM12.isBonus = true;
      unusedM12.bonusValue = "50% counted";
      selectedSubjects.push(unusedM12);
      totalScore += unusedM12.weightedScore;
    } else if (unusedM12 && selectedSubjects.length === 6) {
      // "the worst one of the 6 subjects" — ALL counted subjects, INCLUDING the
      // compulsory core (Chinese/English/Math). The old filter excluded compulsory
      // subjects, so a low core grade (e.g. Chinese L4) could never be the "worst",
      // and M1/M2 was wrongly dropped when the worst *elective* already tied it.
      const worstSubject = selectedSubjects.filter((subject) => !subject.isBonus).sort((a, b) => a.weightedScore - b.weightedScore)[0];
      if (worstSubject) {
        const originalWorstScore = worstSubject.weightedScore;
        const halfReplacementScore = originalWorstScore / 2 + unusedM12.weightedScore / 2;
        if (halfReplacementScore > originalWorstScore) {
          totalScore = totalScore - originalWorstScore + halfReplacementScore;
          worstSubject.weightedScore = originalWorstScore / 2;
          worstSubject.bonusValue = "50% counted";
          unusedM12.used = true;
          unusedM12.weightedScore = unusedM12.weightedScore / 2;
          unusedM12.isBonus = true;
          unusedM12.bonusValue = "50% replacement";
          selectedSubjects.push(unusedM12);
        }
      }
    }
  }

  // ApL the student holds that this programme recognises but doesn't quantify
  // (CUHK advisory-only) — surfaced to the candidate as an advantage, never scored.
  const recognizedApL = programme.apl_advisory_only
    ? Object.entries(studentGrades)
        .filter(([subject, grade]) => categoryBAdvisory(programme, subject, grade))
        .map(([subject]) => subject)
    : [];

  // --- HKDSE retake / repeater penalty -------------------------------------
  // Applied AFTER the base score is finalised, so it never perturbs subject
  // selection. Two models (programme.retake, narrowed in unify 4b-i-retake):
  //   retake_subject (HKU explicit list) — 10% off each SELECTED subject the
  //     student retook. A brand-new subject (never sat before) is untouched.
  //   admission_score (CUHK listed progs) — the WHOLE score is banded down if
  //     the student retook ANYTHING; the specific subject is irrelevant. The
  //     band is a range, so we apply its worst-case upper bound and flag it.
  let retakePenalty: CalculationResult["retakePenalty"];
  const retake = programme.retake;
  if (retake?.penalty && retakenSubjects.length) {
    const retakenSet = new Set(retakenSubjects.map(canonicalSubject));
    const wasRetaken = (subject: string) => retakenSet.has(canonicalSubject(subject));
    if (retake.scope === "retake_subject") {
      const penalisedSubjects: string[] = [];
      let deducted = 0;
      for (const candidate of selectedSubjects) {
        if (!wasRetaken(candidate.subject)) continue;
        const cut = candidate.weightedScore * HKU_RETAKE_RATE;
        deducted += cut;
        candidate.weightedScore -= cut;
        candidate.retakePenalized = true;
        penalisedSubjects.push(candidate.subject);
      }
      if (deducted > 0) {
        const preScore = totalScore;
        totalScore -= deducted;
        retakePenalty = {
          scope: "retake_subject",
          preScore: round(preScore),
          deducted: round(deducted),
          subjects: penalisedSubjects,
        };
      }
    } else if (retake.scope === "admission_score") {
      const factor = cuhkWorstCaseFactor(retake.penalty);
      if (factor < 1 && totalScore > 0) {
        const preScore = totalScore;
        totalScore *= factor;
        retakePenalty = {
          scope: "admission_score",
          preScore: round(preScore),
          deducted: round(preScore - totalScore),
          band: retake.penalty,
          estimated: true,
        };
      }
    }
  }

  // A capped candidate is temporarily marked used to exclude it from later
  // pools. The final explanation should mark only actual contributors.
  if (current) for (const c of candidates) c.used = selectedSubjects.includes(c);
  return {
    totalScore: round(totalScore),
    formula: programme[`formula_${year}`],
    selected: selectedSubjects,
    allCandidates: candidates,
    score_type: programme.formula_estimated ? "estimated" : benchmarks(programme).score_type || "actual",
    ...(current && programme.institution === "CityUHK" && (selectedSubjects.length < 5 ||
      compulsoryConstraint?.subjects?.some(s => !selectedSubjects.some(c => c.subject === s)) ||
      compulsoryPools.some(pool => !selectedSubjects.some(c => pool.subjects?.includes(c.subject))))
      ? { incomplete: true } : {}),
    ...(recognizedApL.length ? { recognizedApL } : {}),
    ...(retakePenalty ? { retakePenalty } : {}),
  };
}

// Derive the base subject count from the formula TEXT, for the institutions
// whose stored `formula_*_id` is unreliable. HKU writes additive formulas
// ("Eng + Best 5" = 6, "Best of Bio/Chem + Best 5" = 6, "2×Eng+2×Math+Best 4"
// = 6) and CityU writes "Best 4 subjects" (= 4) — yet both are stored as id
// "best5". The text is also per-year (HKU JS6602 is Best 4 in 2025 but Best 3
// in 2026), so parsing the year-specific text gets the count AND the year
// right. Returns null when the text doesn't clearly encode a count, so the
// caller falls back to the id-based logic (correct for CUHK/HKUST/PolyU/etc.).
function parseFormulaCount(formula: string, institution: string): number | null {
  if (!formula) return null;
  if (institution !== "HKU" && institution !== "CityUHK") return null;
  // Drop the bonus term ("+ 0.2 x 7th Best Subject"); it's added separately
  // by the bonus_6th/7th blocks and is not part of the base count.
  // Strip the ordinal bonus ("+ 0.2 x 7th Best Subject"). `Best\b[^+]*Subject`
  // tolerates OCR noise between the words (e.g. "0.5 x 6th Best a Subject") while
  // staying within the term, so a real trailing "Best Remaining Subject" (no
  // "x Nth" prefix) is NOT stripped and still counts.
  const f = formula.replace(/\+?\s*\d*\.?\d+\s*x\s*\d+(?:st|nd|rd|th)\s+Best\b[^+]*Subject/gi, " ");

  if (institution === "CityUHK") {
    const core = f.match(/(\d+)\s*core\s*\+\s*(\d+)\s*elective/i);
    if (core) return Number(core[1]) + Number(core[2]);
    const best = f.match(/Best\s+(\d+)\s+subjects?/i);
    return best ? Number(best[1]) : null;
  }

  // HKU: sum each "+"-separated term — a "Best N" pool contributes N, every
  // other term (a named/weighted subject, a "Best of …" pool, a "Best Sci
  // Subject", or a trailing "Best Subject") contributes 1.
  let total = 0;
  let matched = false;
  for (const raw of f.split("+")) {
    const t = raw.trim();
    if (!t) continue;
    const bestN = t.match(/Best\s+(\d+)\b/i);
    if (bestN) { total += Number(bestN[1]); matched = true; continue; }
    // A single-subject term: a "Best of …" pool, any "Best … Subject" (incl.
    // "Best Subject", "Best Remaining Subject", "Best Sci Subject"), or a named
    // subject. The subject regex has no trailing \b so it also matches the full
    // words "English"/"Mathematics"/"Chinese", not just "Eng"/"Math"/"Chin".
    if (/Best of /i.test(t) || /\bBest\b.*\bSubject\b/i.test(t) || /\b(Eng|Math|Chin|M1|M2)/i.test(t)) {
      total += 1; matched = true; continue;
    }
  }
  return matched && total >= 1 && total <= 8 ? total : null;
}

export function getTargetCount(programme: Programme, year: FormulaYear, constraints: Constraint[]) {
  const formula = programme[`formula_${year}`] || "";
  // Primary: the per-year formula text (accurate where the id is too blunt).
  const parsed = parseFormulaCount(formula, programme.institution);
  if (parsed != null) return parsed;

  // Fallback: id-based logic (correct for CUHK/HKUST/PolyU/EdUHK/… whose ids
  // and "Best 5"/"Best 6" texts are reliable).
  const formulaId = programme[`formula_${year}_id`];
  const hasBonus6 = constraints.some((constraint) => constraint.type === "bonus_6th" || constraint.type === "additional_bonus_6th");
  // A `bonus_7th` programme counts SIX base subjects (the bonus is the 7th),
  // mirroring how `bonus_6th` forces 5.
  const hasBonus7 = constraints.some((constraint) => constraint.type === "bonus_7th");
  if (formulaId === "best4") return 4; // CityU "Best 4 subjects" (post-unify-fix id)
  if (formulaId === "best6" || hasBonus7) return 6;
  if (formulaId === "best5" || hasBonus6) return 5;
  if (formula.includes("Best 6") || formula.includes("3 Core + 3 Elective") || formula.includes("4 Core + 2 Elective")) return 6;
  return 5;
}

export function getBonusConstraint(constraints: Constraint[], type: string): (Constraint & { polyu_style?: boolean }) | undefined {
  const constraint = constraints.find((item) => item.type === type);
  if (!constraint && type === "bonus_6th" && constraints.some((item) => item.type === "additional_bonus_6th")) {
    return { type, multiplier: 0.1, polyu_style: true };
  }
  return constraint;
}

// Public eligibility check. A programme may list its requirements as several
// acceptable OR-patterns (`reqs.alternatives`) — e.g. JS1202: "Math 3 + any
// elective" OR "Math 2 + a specific science elective". The student is eligible
// if the base pattern OR any alternative is fully satisfied; we surface the
// details of whichever pattern passes (or the base pattern's, when none do, as
// the most representative failure).
export function checkEligibility(studentGrades: StudentGrades, reqs: MinRequirements, programme: Programme,
  retakenSubjects: string[] = []): EligibilityResult {
  programme = entryPolicy(programme);
  const result = checkPatterns(studentGrades, reqs, programme);
  if (programme.retake?.excludes_repeaters && retakenSubjects.length) {
    return { eligible: false, details: [...result.details, {
      label: "Single sitting", pass: false, got: "Retaken subjects", need: "No repeaters",
    }] };
  }
  return result;
}

function checkPatterns(studentGrades: StudentGrades, reqs: MinRequirements, programme: Programme): EligibilityResult {
  const base = checkPattern(studentGrades, reqs, programme);
  const alts = reqs?.alternatives;
  if (base.eligible || !alts || alts.length === 0) return base;
  for (const alt of alts) {
    // Ignore any nested `alternatives` on an alternative (one level deep).
    const r = checkPattern(studentGrades, { ...alt, alternatives: undefined }, programme);
    if (r.eligible) return r;
  }
  return base;
}

function checkPattern(studentGrades: StudentGrades, reqs: MinRequirements, programme: Programme): EligibilityResult {
  const details: EligibilityDetail[] = [];
  let eligible = true;
  for (const key of ["chi", "eng", "math", "csd"] as const) {
    const studentGrade = studentGrades[mapReqKeyToSubject(key)];
    const reqGrade = reqs?.[key];
    if (!reqGrade && programme.admission_year === 2027) continue;
    if (key === "csd" && programme.liberal_studies && studentGrades[LS_SUBJECT] &&
        studentGrade !== "A" && studentGrade !== "Attained"
        && !(studentGrade && programme.liberal_studies.only_if_csd_not_taken)) {
      const grade = studentGrades[LS_SUBJECT];
      const pass = liberalStudiesPass(programme, grade);
      if (!pass) eligible = false;
      details.push({ label: "LS", pass, got: grade,
        need: programme.liberal_studies.accepts_for_csd ? programme.liberal_studies.min_grade : "A" });
      continue;
    }
    const pass = key === "csd" && programme.admission_year === 2027
      ? studentGrade === "A" || studentGrade === "Attained"
      : compareGrades(studentGrade, reqGrade, programme);
    if (!pass) eligible = false;
    details.push({ label: key.toUpperCase(), pass, got: studentGrade || "N/A", need: reqGrade });
  }

  // Subjects that can never fill an elective slot: the three required cores and
  // CSD. CSD is "Attained"/"A" — not an elective — but its grade evaluates to 2,
  // so without this exclusion it could wrongly satisfy an "Any" pool at grade ≤2.
  const used = new Set([
    "Chinese Language",
    "English Language",
    "Mathematics (Compulsory Part)",
    CSD_SUBJECT,
    LS_SUBJECT,
  ]);

  // Assign the student's spare subjects to the elective pools as a whole rather
  // than greedily one pool at a time. Greedy order lets an unconstrained "Any"
  // pool swallow a subject that a specific pool needs — e.g. JS4719 requires
  // [Any] + [M1/M2]; a candidate with one elective + M1/2 must put the elective
  // in "Any" and M1/2 in the M1/M2 slot. Bipartite matching finds that.
  const electiveDefs: Array<{ label: string; pool?: RequirementPool }> = [
    { label: "Elective 1", pool: reqs?.elect1 },
    { label: "Elective 2", pool: reqs?.elect2 },
  ];
  const definedPools = electiveDefs.map((e) => e.pool).filter((p): p is RequirementPool => !!p);
  const assigned = matchElectives(studentGrades, definedPools, used, programme);

  let poolIdx = 0;
  for (const def of electiveDefs) {
    if (!def.pool) {
      if (programme.admission_year !== 2027) details.push({ label: def.label, pass: true, got: "N/A", need: "N/A" });
      continue;
    }
    const got = assigned[poolIdx++];
    const pass = got.length >= def.pool.count;
    if (!pass) eligible = false;
    details.push({
      label: def.label,
      pass,
      got: got.length > 0 ? got.map(s => studentGrades[s]).join(" / ") : "None",
      need: def.pool.grade,
      note: def.pool.note || def.pool.subjects.join("/") || "",
    });
  }

  return { eligible, details };
}

// Extra admission gate beyond the per-subject requirements, applied AFTER the
// score is computed (so it can test the total). Data-driven via
// `programme.extra_eligibility` — e.g. CUHK MBChB-GPS (JS4502): total ≥ 40 with
// 5** in any 4 subjects. Returns the eligibility result, failing it (and adding a
// detail row) when the gate isn't met.
export function applyExtraEligibility(
  result: EligibilityResult,
  programme: Programme,
  studentGrades: StudentGrades,
  totalScore: number,
): EligibilityResult {
  const rule = programme.extra_eligibility;
  if (!rule) return result;
  const topGrade = rule.top_grade || "5**";
  const topCount = Object.entries(studentGrades).filter(([s, g]) => g === topGrade && s !== LS_SUBJECT).length;
  const scoreOk = typeof rule.min_total !== "number" || totalScore >= rule.min_total;
  const topOk = typeof rule.min_top_grade_count !== "number" || topCount >= rule.min_top_grade_count;
  if (scoreOk && topOk) return result;
  const needParts: string[] = [];
  if (typeof rule.min_total === "number") needParts.push(`≥${rule.min_total}`);
  if (typeof rule.min_top_grade_count === "number") needParts.push(`${rule.min_top_grade_count}× ${topGrade}`);
  return {
    eligible: false,
    details: [
      ...result.details,
      { label: "Extra requirement", pass: false, got: `${totalScore.toFixed(1)}, ${topCount}× ${topGrade}`, need: needParts.join(" + ") },
    ],
  };
}

// Whether a student subject (at `grade`) can fill a slot of `pool`.
export function electiveCanTake(pool: RequirementPool, subject: string, grade: string, programme: Programme) {
  if (programme.admission_year === 2027 &&
      (!SUBJECT_ORDER.has(subject) || subject === LS_SUBJECT || CORE_SUBJECTS.includes(subject))) return false;
  if (isModule(subject) && (pool.exclude_m1_m2 || programme.allow_m1_m2 === false)) return false;
  let isMatch =
    pool.subjects.includes("Any") ||
    pool.subjects.includes("*") ||
    // "CategoryA" token: any Category A elective — by definition this EXCLUDES
    // M1/M2 (Extended Maths, not in the Cat A list) and Cat C/B subjects. Used
    // e.g. for HKBU's first elective ("must be Category A, excluding M1/M2").
    (pool.subjects.includes("CategoryA") && CAT_A_SET.has(canonicalSubject(subject))) ||
    includesM12Aware(pool.subjects, subject);
  if (programme.admission_year !== 2027 && !isMatch && pool.note?.includes("Category A") && (subject.includes("Module 1") || subject.includes("Module 2"))) {
    isMatch = true;
  }
  if (!isMatch) return false;
  // Applied Learning (Cat B): its own acceptance + level rule (not a DSE grade, so
  // it skips the numeric compareGrades below).
  if (isCategoryBSubject(subject)) return categoryBCanSatisfyElective(programme, subject, grade, pool);
  if (!categoryCCanSatisfyElective(programme, subject, grade, pool)) return false;
  if (isCategoryCSubject(subject) && (programme.category_c_eligibility_levels?.[subject]?.[grade] !== undefined ||
      (programme.institution === "SSSDP" && programme.category_c_policy === "score_excluded"))) return true;
  return compareGrades(grade, pool.grade, programme, subject);
}

// Max bipartite matching of the student's spare subjects to the elective
// requirement pools. Each pool contributes `count` slots; every subject fills
// at most one slot. Returns, per pool (in input order), the subjects assigned
// to it — a pool is satisfied iff it receives `count` subjects. Solving this
// globally (vs greedily per pool) is what lets a constrained pool reserve the
// only subject that fits it, so a feasible assignment is always found when one
// exists (and the result is never worse than the old greedy pass).
function matchElectives(
  studentGrades: StudentGrades,
  pools: RequirementPool[],
  used: Set<string>,
  programme: Programme,
): string[][] {
  const subjects = Object.keys(studentGrades).filter(
    // Exclude UI slot POINTER keys only — NOT any colon: Cat-C languages
    // ("Japanese: …") and Combined Science are real subjects that must be able to
    // satisfy an elective requirement (same trap as the scoring filters).
    (s) => !used.has(s) && !SLOT_BOOKKEEPING_KEY.test(s),
  );

  // Expand each pool into `count` slots, then build slot → eligible-subject adjacency.
  const slotPool: number[] = [];
  pools.forEach((pool, pi) => {
    for (let i = 0; i < Math.max(0, pool.count || 0); i++) slotPool.push(pi);
  });
  const adj: number[][] = slotPool.map((pi) =>
    subjects
      .map((s, si) => (electiveCanTake(pools[pi], s, studentGrades[s] as string, programme) ? si : -1))
      .filter((si) => si >= 0),
  );

  // With category caps, a maximum matching of subjects alone is insufficient.
  // Enumerate feasible assignments for the two or three positions, including
  // partial matches for the detail view. One subject may never fill two slots.
  if (programme.admission_year === 2027) {
    const order = slotPool.map((_, i) => i).sort((a, b) => adj[a].length - adj[b].length);
    // The number of results an institution scores may exceed the number
    // that can fulfil the minimum entry requirements (e.g. Lingnan ApL).
    const maxApL = programme.apl_eligibility_max ?? programme.apl_max ?? 1;
    const maxLanguages = programme.category_c_eligibility_max ?? programme.category_c_max ?? 1;
    const picked: number[] = [];
    let best: number[] = [];
    let bestCount = -1;
    function assign(pos: number, count: number, apl: number, lang: number, modules: number) {
      if (count + order.length - pos <= bestCount) return;
      if (pos === order.length) { best = picked.slice(); bestCount = count; return; }
      const slot = order[pos];
      for (const index of adj[slot]) {
        if (picked.includes(index)) continue;
        const name = subjects[index];
        if (apl && isCategoryBSubject(name) && picked.some(i =>
          i >= 0 && courseIdentity(subjects[i]) === courseIdentity(name))) continue;
        const b = apl + Number(isCategoryBSubject(name));
        const c = lang + Number(isCategoryCSubject(name));
        const m = modules + Number(isModule(name));
        if (b > maxApL || c > maxLanguages || m > 1) continue;
        picked[slot] = index;
        assign(pos + 1, count + 1, b, c, m);
        picked[slot] = -1;
        if (bestCount === order.length) return;
      }
      picked[slot] = -1;
      assign(pos + 1, count, apl, lang, modules);
    }
    assign(0, 0, 0, 0, 0);
    const matches: string[][] = pools.map(() => []);
    best.forEach((subject, i) => { if (subject >= 0) matches[slotPool[i]].push(subjects[subject]); });
    return matches;
  }

  // Kuhn's algorithm. Most-constrained slots first → deterministic max matching.
  const subjToSlot = new Array<number>(subjects.length).fill(-1);
  const slotToSubj = new Array<number>(slotPool.length).fill(-1);
  const augment = (slot: number, seen: boolean[]): boolean => {
    for (const si of adj[slot]) {
      if (seen[si]) continue;
      seen[si] = true;
      if (subjToSlot[si] === -1 || augment(subjToSlot[si], seen)) {
        subjToSlot[si] = slot;
        slotToSubj[slot] = si;
        return true;
      }
    }
    return false;
  };
  const order = slotPool.map((_, k) => k).sort((a, b) => adj[a].length - adj[b].length);
  for (const slot of order) augment(slot, new Array<boolean>(subjects.length).fill(false));

  const perPool: string[][] = pools.map(() => []);
  slotToSubj.forEach((si, slot) => {
    if (si >= 0) perPool[slotPool[slot]].push(subjects[si]);
  });
  return perPool;
}

export function compareGrades(student: string | undefined, required: string | undefined, programme: Programme, subject?: string) {
  if (!required) return true;
  if (!student) return false;
  const convTable = programme.score_conversion_table.category_a || {};
  const catCTable = programme.score_conversion_table.category_c || {};
  const val = (grade: string) => {
    const normalized = String(grade).toUpperCase();
    // Only map ACTUAL Category C grades (A–E / C2 / N1 / …) through the Cat C
    // points policy. The required side is a numeric DSE level (e.g. "3"); routing
    // that through the Cat C function returns 0, which would let any Cat C pass
    // satisfy even a Level-4/5 elective. Letting the numeric required fall through
    // to the conversion table keeps both sides on the same point scale, so a Cat C
    // grade's institution-mapped points are compared against the real level.
    if (subject && isCategoryCSubject(subject) && isCategoryCGrade(normalized)) return categoryCBasePoints(programme, subject, normalized, catCTable) ?? 0;
    // "Attained" (CSD) is a pass/fail requirement, not a scored grade. The
    // scoring table maps "A"/"attained" to 0 points (correct for scoring), so it
    // MUST resolve to a pass-value here — before the table — otherwise a required
    // "A" reads as 0, a student "U" also reads as 0, and 0 >= 0 wrongly passes an
    // unattained CSD as eligible.
    if (normalized === "A" || normalized === "ATTAINED") return 2;
    if (convTable[normalized] !== undefined) return convTable[normalized];
    if (catCTable[normalized] !== undefined) return catCTable[normalized];
    return Number.parseFloat(normalized) || 0;
  };
  return val(student) >= val(required);
}

function mapReqKeyToSubject(key: "chi" | "eng" | "math" | "csd") {
  return {
    chi: "Chinese Language",
    eng: "English Language",
    math: "Mathematics (Compulsory Part)",
    csd: CSD_SUBJECT,
  }[key];
}
