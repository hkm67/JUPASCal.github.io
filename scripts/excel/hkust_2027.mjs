// HKUST has three ordered slots plus the optional sixth-subject bonus.
// A row per remaining subject updates the best score for each subset of
// those four slots. A transition reads ONLY the previous row, so a subject
// cannot occupy two slots. Each branch uses 16 states per remaining subject.
import { app, SLOTS, SUBJECTS } from "./app_2027.mjs";
import { addr, APL_ENTERED, col, Grid, input, slots, together } from "./tables_2027.mjs";

function category(s) {
  return app.isCategoryBSubject(s) ? "Category B" : app.isCategoryCSubject(s) ? "Category C"
    : app.CORE_SUBJECTS.includes(s) ? "Core" : "Category A";
}

function rate(slot, subject) {
  if (slot.eligible_categories?.length && !slot.eligible_categories.includes(category(subject))) return 0;
  if (slot.subject_filter?.length && !slot.subject_filter.includes(subject)) return 0;
  return slot.weights?.find(group => group.subjects.includes(subject))?.weight ?? 1;
}

// Exact integer objective, no fractional tie perturbation. The upper digits
// hold cents. Four two-digit subject ranks preserve the canonical order on a
// tie and recover the selected subjects for All in One. With 16 candidate
// rows and three slots plus a bonus the values fit within Excel's precision.
const CENTS = 100_000_000;
const DIGITS = [1_000_000, 10_000, 100, 1];
const ABSENT = -1_000_000_000_000;
const MASKS = Array.from({ length: 16 }, (_, i) => i);

function transition(row, first, mask) {
  if (mask === 0) return 0;
  const prior = q => row === first ? (q === 0 ? 0 : ABSENT) : col(12 + q) + (row - 1);
  const options = [prior(mask)];
  for (let j = 0; j < 4; j++) {
    if (mask & (1 << j)) options.push(prior(mask ^ (1 << j)) + "+" + col(8 + j) + row);
  }
  return `=MAX(${options.join(",")})`;
}

export class Hkust {
  constructor(weights) {
    this.weights = weights;
    this.dp = new Grid("HKUST slots", ["First use", "Subject", "Base", "Pool 1", "Pool 2", "Pool 3", "Bonus",
      "Key 1", "Key 2", "Key 3", "Key 6th", ...MASKS.map(i => "Set " + i)]);
    this.winners = new Grid("HKUST picks", ["First use", "Remaining", "Entered", "Take 1", "Take 2", "Take 3",
      "Set", "Best", "Cents", "Pool 1", "Pool 2", "Pool 3", "Bonus"]);
  }

  branch(label, required, pools, bonus, engine) {
    // The published recipes always widen their eligibility from slot 1 to 3.
    // Therefore the number of compulsory fills only depends on the counts in
    // each pool. Reject a future non-nested recipe rather than over-scoring it.
    if (required.size !== 2 || pools.length !== 3 || SLOTS.length >= 100 ||
      SUBJECTS.some(s => (rate(pools[0], s) && !rate(pools[1], s))
        || (rate(pools[1], s) && !rate(pools[2], s)))) {
      throw new Error("Review changed HKUST pool order " + label);
    }
    const weight = pools.map((slot, i) =>
      this.weights.add(label + " pool " + (i + 1), subject => rate(slot, subject)));
    const bonusRate = bonus.max_attainable_weighting * (bonus.bonus_percentage / 100);
    weight.push(this.weights.add(label + " bonus", s =>
      !bonus.bonus_eligible_categories || bonus.bonus_eligible_categories.includes(category(s)) ? bonusRate : 0));
    const first = this.dp.next;
    const items = new Map();
    for (const [i, s] of SLOTS.entries()) {
      if (required.has(i)) continue;
      const r = this.dp.next;
      const ranking = input("I", i + 2);
      const keys = DIGITS.map((factor, j) => {
        const w = col(4 + j) + r;
        return `=IF(AND(C${r}>0,${w}>0),ROUND(C${r}*${w}*100,0)*${CENTS}+${ranking}*${factor},${ABSENT})`;
      });
      this.dp.append(label, s.label, `=${engine.base[i]}*${engine.allowed[i]}`,
        ...weight.slice(0, 3).map(v => "=" + v[i]), `=IF(C${r}>=3,${weight[3][i]},0)`,
        ...keys, ...MASKS.map(mask => transition(r, first, mask)));
      items.set(i, r);
    }
    const last = this.dp.next - 1;
    const counted = column => `COUNTIFS(${together(addr(this.dp.sheet, column, first), addr(this.dp.sheet, column, last))},">0")`;
    const r = this.winners.next;
    const requiredCount = [...required.keys()].map(i => `--(${engine.base[i]}>0)`).join("+");
    const results = together(addr(this.dp.sheet, "L", last), addr(this.dp.sheet, "AA", last));
    // An uncredited ApL result still occupies HKUST's single ApL input row.
    this.winners.append(label, "=" + counted("C"),
      `=B${r}+${requiredCount}+IF(MAX(${engine.base[8]},${engine.base[9]})=0,${APL_ENTERED},0)`,
      `=--AND(B${r}>=1,${counted("H")}>0)`,
      `=--AND(B${r}>=2,${counted("I")}>D${r})`,
      `=--AND(B${r}>=3,${counted("J")}>D${r}+E${r})`,
      `=D${r}+2*E${r}+4*F${r}`,
      `=MAX(INDEX(${results},1,G${r}+1),IF(C${r}>=6,INDEX(${results},1,G${r}+9),0))`,
      `=INT(H${r}/${CENTS})`, ...DIGITS.map(n => `=MOD(INT(H${r}/${n}),100)`));
    const chosen = slots(i => {
      if (required.has(i)) return String(required.get(i));
      let multiplier = "0";
      for (let j = 3; j >= 0; j--) {
        const picked = addr(this.winners.sheet, col(10 + j), r);
        const points = addr(this.dp.sheet, col(4 + j), items.get(i));
        multiplier = `IF(AND(${picked}>0,${input("I", i + 2)}=${picked}),${points},${multiplier})`;
      }
      return multiplier;
    });
    return { chosen, total: addr(this.winners.sheet, "I", r) };
  }

  select(label, steps, bonus, engine) {
    const required = new Map(steps.filter(s => s.type === "required")
      .map(step => [SLOTS.findIndex(s => s.fixed === step.subject), step.weight ?? 1]));
    if (required.has(-1)) throw new Error("Unknown required HKUST subject " + label);
    const options = steps.find(s => s.type === "better_of")?.options
      ?? [steps.filter(s => s.type === "best_from_pool")];
    if (options.length > 2) throw new Error("Review additional HKUST branches " + label);
    const [first, other] = options.map((pools, i) =>
      this.branch(label + "/" + (i + 1), required, pools, bonus, engine));
    const weights = slots(i => !other || required.has(i) ? first.chosen[i]
      : `IF(${other.total}>${first.total},${other.chosen[i]},${first.chosen[i]})`);
    return { required, weights };
  }
}
