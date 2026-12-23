import type { CandidateScore, Constraint, HkustFormulaStep } from "../types/jupas";
import { CORE_SUBJECTS, M12_SUBJECT, M1_SUBJECT, M2_SUBJECT, normalizeSubjectKey } from "./subjects";
import { isCategoryBSubject } from "./categoryB";
import { isCategoryCSubject } from "./categoryC";

type Slot = { eligible: Set<string>; subjects: Set<string>; weights: Map<string, number> };
type Recipe = { required: HkustFormulaStep[]; alternatives: Slot[][] };
const recipes = new WeakMap<HkustFormulaStep[], Recipe>();

function compile(steps: HkustFormulaStep[]): Recipe {
  const cached = recipes.get(steps);
  if (cached) return cached;
  const slot = (step: HkustFormulaStep): Slot => ({
    eligible: new Set(step.eligible_categories),
    subjects: new Set(step.subject_filter?.map(normalizeSubjectKey)),
    weights: new Map((step.weights ?? []).flatMap(g => g.subjects.map(s => [normalizeSubjectKey(s), g.weight]))),
  });
  const branches = steps.find(s => s.type === "better_of")?.options;
  const result = {
    required: steps.filter(s => s.type === "required").map(s => ({
      ...s, subject: s.subject && normalizeSubjectKey(s.subject),
    })),
    alternatives: (branches ?? [steps.filter(s => s.type === "best_from_pool")]).map(branch => branch.map(slot)),
  };
  recipes.set(steps, result);
  return result;
}

function category(subject: string) {
  if (isCategoryBSubject(subject)) return "Category B";
  if (isCategoryCSubject(subject)) return "Category C";
  return CORE_SUBJECTS.includes(subject) ? "Core" : "Category A";
}

// Both HKUST calculators round each contribution, including the bonus,
// before comparing alternatives and assigning a band.
function contribution(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// HKUST allocates five positions. A missing science leaves a zero in its
// position, so the best unused subject can still earn the sixth-subject bonus.
// Maximise the whole score, including the bonus, across both alternative recipes.
export function selectHkust(
  steps: HkustFormulaStep[], candidates: CandidateScore[], bonus: Constraint, enteredCount: number,
): CandidateScore[] {
  const recipe = compile(steps);
  const selected: CandidateScore[] = [];
  function take(c: CandidateScore, multiplier: number, compulsory: boolean) {
    c.used = true;
    c.isCompulsory = compulsory;
    c.multiplier = multiplier;
    c.weightedScore = contribution(c.basePoints * multiplier);
    selected.push(c);
  }
  for (const step of recipe.required) {
    const c = candidates.find(s => s.subject === step.subject);
    if (c) take(c, step.weight ?? 1, true);
  }
  const rate = Number(bonus.max_attainable_weighting) * (Number(bonus.bonus_percentage) / 100);
  const bonusCategories = bonus.bonus_eligible_categories as string[] | undefined;
  const remaining = candidates.filter(c => !c.used);
  const categories = remaining.map(c => category(c.subject));
  // The university tests how many rows were entered, including its single
  // "Best Category B Subject Result" row, even if that row scores zero.
  const bonusOrder = enteredCount < 6 ? [] : remaining.map((_, i) => i)
    .filter(i => remaining[i].basePoints >= 3 && (!bonusCategories || bonusCategories.includes(categories[i])))
    .sort((i, j) => remaining[j].basePoints - remaining[i].basePoints);
  let best = -1;
  let bestBonus: CandidateScore | undefined;
  type Pick = { c: CandidateScore; weight: number };
  let winners: Pick[] = [];
  const selectedSlots: Pick[] = [];
  for (const branch of recipe.alternatives) {
    // The archived calculators request only as many positions as the
    // applicant supplied. A required science can occupy an empty position.
    const slots = branch.slice(0, remaining.length);
    const options = slots.map(slot => {
      const choices: Pick[] = [];
      for (let i = 0; i < remaining.length; i++) {
        const c = remaining[i];
        if (slot.eligible.size && !slot.eligible.has(categories[i])) continue;
        const subject = c.subject === M12_SUBJECT
          ? (slot.subjects.has(M2_SUBJECT) && !slot.subjects.has(M1_SUBJECT) ? M2_SUBJECT : M1_SUBJECT) : c.subject;
        if (slot.subjects.size && !slot.subjects.has(subject)) continue;
        choices.push({ c, weight: slot.weights.get(subject) ?? 1 });
      }
      return choices;
    });
    function search(pos: number, sum: number) {
      if (pos === options.length) {
        let extra: CandidateScore | undefined;
        for (const i of bonusOrder) {
          if (!remaining[i].used) { extra = remaining[i]; break; }
        }
        const score = sum + (extra ? contribution(extra.basePoints * rate) : 0);
        if (score > best) {
          best = score;
          bestBonus = extra;
          winners = selectedSlots.slice();
        }
        return;
      }
      let filled = false;
      for (const pick of options[pos]) {
        if (pick.c.used) continue;
        filled = true;
        pick.c.used = true;
        selectedSlots.push(pick);
        search(pos + 1, sum + contribution(pick.c.basePoints * pick.weight));
        selectedSlots.pop();
        pick.c.used = false;
      }
      if (!filled) search(pos + 1, sum);
    }
    search(0, 0);
  }
  for (const { c, weight } of winners) take(c, weight, false);
  if (bestBonus) {
    take(bestBonus, rate, false);
    bestBonus.isBonus = true;
    bestBonus.bonusValue = "+" + (bestBonus.basePoints / 8.5 * Number(bonus.bonus_percentage)).toFixed(2) + "% of total";
  }
  return selected;
}
