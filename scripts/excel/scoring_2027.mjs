// Compile a reusable Excel row per distinct scoring policy. Points, subject
// weights and eligibility mappings are static source tables. Student-specific
// rankings, caps, allocation, bonuses and deductions are live Excel formulas.
import { app, CSD, LANGUAGES, LS, SLOT, SLOTS } from "./app_2027.mjs";
import { across, addr, allowedLS, asFormula, Grid, input, joinSum, names, RETAKER, SAME_APL, slots, symbols, basePoints } from "./tables_2027.mjs";
import { Hkust } from "./hkust_2027.mjs";

const SUPPORTED = new Set([
  "compulsory_subjects", "compulsory_subject_pool", "max_weighted_subjects", "round_contributions",
  "bonus_6th", "bonus_7th", "additional_bonus_6th", "m1m2_half_replacement",
  "best_of_math_extended_or_category_c", "max_category_b_c", "hkust_weighted_best",
]);

const blocks = ["base", "weight", "weighted", "forced", "allowed", "priority", "extra", "counted"];
export function engineRow(row, sheet = "計分版") {
  const cells = Object.fromEntries(blocks.map((name, n) => [name, symbols(10 + n * SLOTS.length, row, sheet)]));
  return { ...cells, row, score: addr(sheet, "H", row), complete: addr(sheet, "I", row), factor: addr(sheet, "G", row) };
}

// Rank by contribution, breaking ties by the app's canonical subject order.
// The lower three digits are only used for ordering. Never add them to a score.
const ordering = (value, i, tie = input("I", i + 2)) => `ROUND((${value})*100000,0)*1000+${tie}`;
const rank = (value, i, eligible) => `IF(${eligible},${ordering(value, i)},0)`;
const product = (a, b) => `(${a})*(${b})`;
const keep = (e, i, r) => `AND(${e.priority[i]}>0,${e.priority[i]}>=D${r})`;
const NONE = 100_000_000_000;
const constants = value => slots(() => String(value));
const isApL = i => i === 8 || i === 9;

function defaultWeights(p, year) {
  const w = new Map(Object.entries(p["subject_weights_" + year]).map(([s, value]) => [app.normalizeSubjectKey(s), value]));
  const electives = app.CAT_A_SUBJECTS.filter(s => w.has(s)).map(s => w.get(s));
  const dense = electives.length >= app.CAT_A_SUBJECTS.length * 0.6;
  const b = dense ? app.modalWeight(electives) : 1;
  const c = dense ? Math.min(...electives) : 1;
  return s => w.get(s) ?? p.default_weight ?? (app.isCategoryBSubject(s) ? b : app.isCategoryCSubject(s) ? c : 1);
}

class Pools extends Grid {
  constructor() {
    super("Pools", ["First use", "Rule", "Count", "Weight", "Cutoff", "Unfilled", "Picked", ...names("Rank"), ...names("Use")]);
  }
  pick(label, rule, keys, count, weight = 1, reserve = false) {
    const r = this.next;
    const ranks = symbols(8, r);
    const picks = symbols(8 + SLOTS.length, r);
    this.append(label, rule, count, weight, `=LARGE(${across(ranks)},MAX(1,C${r}))`,
      reserve ? `=C${r}-G${r}` : 0, `=SUM(${across(picks)})`,
      ...keys.map(asFormula), ...ranks.map(key => `=--AND(C${r}>0,${key}>0,${key}>=E${r})`));
    return { ranks: symbols(8, r, this.sheet), wins: symbols(8 + SLOTS.length, r, this.sheet), weight: addr(this.sheet, "D", r),
      picked: addr(this.sheet, "G", r), unfilled: addr(this.sheet, "F", r) };
  }
}

function retakePolicy(p) {
  const rt = p.retake;
  if (!rt?.penalty) return { subject: 1, total: 1 };
  if (rt.scope === "retake_subject") return { subject: 1 - app.HKU_RETAKE_RATE, total: 1 };
  if (rt.scope === "admission_score") return { subject: 1, total: app.cuhkWorstCaseFactor(rt.penalty) };
  throw new Error("Review new retake penalty for " + p.jupas_code);
}

export class Scoring {
  constructor(points, weights) {
    this.points = points;
    this.weights = weights;
    this.pools = new Pools();
    this.hkust = new Hkust(weights);
    this.cache = new Map();
    this.engine = new Grid("計分版", ["First use", "Best N", "Reserved", "Cutoff", "Bonus", "Half", "Retake factor",
      "Score", "Complete", ...blocks.flatMap(names)]);
  }

  // Positional pools consume a subject once. Two rules sharing a slot tag
  // compete for a single position. A later rule cannot claim it again.
  weightedPools(plan, e) {
    const earlier = [];
    for (const pool of plan.bestOf) {
      const members = this.weights.add(plan.label + " pool", s => app.includesM12Aware(pool.subjects, s));
      const prior = pool.slot ? earlier.filter(a => a.slot === pool.slot) : [];
      const keys = slots(i => {
        const conditions = [`${e.base[i]}>0`, `${members[i]}=1`, ...earlier.map(a => a.wins[i] + "=0"),
          ...prior.map(a => a.picked + "=0")];
        return rank(product(e.base[i], plan.ordinary[i]), i, `AND(${conditions.join(",")})`);
      });
      earlier.push({ slot: pool.slot, ...this.pools.pick(plan.label, "Weight", keys, pool.count, pool.weight) });
    }
    return slots(i => earlier.length
      ? `MAX(${plan.ordinary[i]},${earlier.map(a => product(a.wins[i], a.weight)).join(",")})`
      : plan.ordinary[i]);
  }

  caps(plan, e, weight) {
    const allowed = e.base.map(v => `--(${v}>0)`);
    const include = (indices, reason, limit, value) => {
      const keys = slots(i => indices.includes(i) ? rank(value(i), i, `(${allowed[i]})=1`) : "0");
      const chosen = this.pools.pick(plan.label, reason, keys, limit);
      for (const i of indices) allowed[i] = chosen.wins[i];
    };
    // Both the old and new titles of certain ApL courses are available for
    // repeaters. For a single course identity keep only its best result.
    if (plan.apl) {
      const limit = plan.hkust ? 1 : `=IF(${SAME_APL},1,${plan.aplMax})`;
      include([8, 9], "ApL", limit, i => plan.hkust ? e.base[i]
        : `IF(${SAME_APL},${e.base[i]},${product(e.base[i], weight[i])})`);
    }
    const weighted = i => product(e.base[i], weight[i]);
    if (plan.langMax === 0) {
      for (const i of LANGUAGES) allowed[i] = "0";
    } else if (plan.langMax < LANGUAGES.length) {
      include(LANGUAGES, "Language", plan.langMax, i => plan.hkust ? e.base[i] : weighted(i));
    }
    for (const c of plan.constraints) {
      if (c.type === "max_category_b_c") include([8, 9, ...LANGUAGES], "B/C", c.limit ?? 1, weighted);
      if (c.type === "best_of_math_extended_or_category_c") include([3, ...LANGUAGES], "M/C", 1, weighted);
    }
    return allowed;
  }

  capWeights(plan, e, initial) {
    const cap = plan.constraints.find(c => c.type === "max_weighted_subjects");
    if (!cap) return { weights: initial };
    const keys = slots(i => {
      const score = product(e.base[i], initial[i]);
      const order = cap.order === "weighted_score"
        ? `${score}*1000+${initial[i]}` : `(${initial[i]})*1000+${score}`;
      return rank(order, i, `AND(${e.allowed[i]}=1,${initial[i]}>1)`);
    });
    const selected = this.pools.pick(plan.label, "Max weighted", keys, cap.limit);
    const weights = slots(i => `IF(OR(${selected.wins[i]}=1,${initial[i]}<=1),${initial[i]},1)`);
    // JS4601 sorts candidates before reducing the fourth multiplier to 1.
    // Keep that order for ties between its reduced score and a core subject.
    const ties = selected.ranks.map((key, i) =>
      `IF(${key}>0,${SLOTS.length}+COUNTIF(${across(selected.ranks)},"<="&${key}),${input("I", i + 2)})`);
    return { weights, ties };
  }

  compulsory(plan, e) {
    const group = plan.constraints.find(c => c.type === "compulsory_subjects")?.subjects ?? [];
    const matches = this.weights.add(plan.label + " required", s => app.includesM12Aware(group, s === LS ? CSD : s));
    const required = slots(i => group.length ? `--AND(${matches[i]}=1,${e.base[i]}>0)` : "0");
    const pools = [];
    for (const rule of plan.constraints.filter(c => c.type === "compulsory_subject_pool")) {
      const member = this.weights.add(plan.label + " compulsory pool", s => app.includesM12Aware(rule.subjects, s));
      const keys = slots(i => {
        const conditions = [e.allowed[i] + "=1", member[i] + "=1", required[i] + "=0",
          ...pools.map(previous => previous.wins[i] + "=0")];
        return rank(e.weighted[i], i, `AND(${conditions.join(",")})`);
      });
      pools.push(this.pools.pick(plan.label, "Required", keys, rule.count, 1, rule.reserve));
    }
    const forced = slots(i => [required[i], ...pools.map(p => p.wins[i])].join("+"));
    const reserve = joinSum(pools.map(p => p.unfilled));
    const checks = [`COUNTIFS(${across(e.priority)},">0")>=5`];
    if (group.length) checks.push(`${joinSum(required)}=${group.length}`);
    checks.push(...pools.map(p => p.picked + ">0"));
    return { forced, reserve, complete: plan.city ? `--AND(${checks.join(",")})` : "1" };
  }

  emitGeneric(plan, e) {
    const { constraints, label, target, retake } = plan;
    const r = e.row;
    // Pools read from a separate worksheet, so give every pool a qualified
    // reference. Only use local references in the row we emit below.
    const outer = engineRow(r);
    const initial = this.weightedPools(plan, outer);
    const allowed = this.caps(plan, outer, initial);
    const { weights, ties } = this.capWeights(plan, outer, initial);
    const decimals = constraints.find(c => c.type === "round_contributions");
    const weighted = slots(i => {
      const points = product(e.base[i], e.weight[i]);
      return decimals ? `ROUND(${points},${decimals.digits ?? 2})` : points;
    });
    const { forced, reserve, complete } = this.compulsory(plan, outer);
    const half = constraints.some(c => c.type === "m1m2_half_replacement");
    const sixth = app.getBonusConstraint(constraints, "bonus_6th");
    const seventh = app.getBonusConstraint(constraints, "bonus_7th");
    const bonus = sixth || seventh;
    if (Number(half) + Number(!!sixth) + Number(!!seventh) > 1 || sixth && target !== 5 || seventh && target !== 6) {
      throw new Error("Review combined bonus rules for " + label);
    }
    // Reserve positions first. A weighted tie leaves the larger qualifying
    // sixth subject available to PolyU. M1/M2 stays out of the medicine base.
    const priority = slots(i => {
      if (half && i === 3 || plan.bonusOnly && isApL(i)) return "0";
      const tie = bonus?.polyu_style ? `+IF(${e.base[i]}<3,500,0)` : "";
      return `IF(${e.allowed[i]}=0,0,${e.forced[i]}*10000000000+${ordering(e.weighted[i], i, ties?.[i])}${tie})`;
    });
    const extra = slots(i => {
      if (half) {
        // Minimum contribution, preferring a compulsory subject on ties.
        return `IF(${keep(e, i, r)},ROUND(${e.weighted[i]}*100000,0)*1000+(1-${e.forced[i]})*500+${input("C", i + 2)},${NONE})`;
      }
      if (!bonus) return "0";
      const eligible = [e.allowed[i] + "=1", `NOT(${keep(e, i, r)})`];
      if (bonus.polyu_style) eligible.push(e.base[i] + ">=3");
      return rank(e.weighted[i], i, `AND(${eligible.join(",")})`);
    });
    const counted = slots(i => {
      const points = e.weighted[i];
      let result = `IF(${keep(e, i, r)},${points},0)`;
      if (half) {
        result = i === 3 ? `IF(F${r}>0,${points}/2,0)`
          : `IF(${keep(e, i, r)},IF(${e.extra[i]}=F${r},${points}/2,${points}),0)`;
      } else if (bonus) {
        result += `+IF(AND(E${r}>0,E${r}=${e.extra[i]}),${points}*${bonus.multiplier},0)`;
      }
      if (retake.subject < 1) result = `(${result})*IF(${input("G", i + 2)}=1,${retake.subject},1)`;
      return result;
    });
    this.engine.append(label, target, "=" + reserve, `=LARGE(${across(e.priority)},MAX(1,B${r}-C${r}))`,
      bonus ? `=IF(COUNTIFS(${across(e.priority)},">0")+C${r}>=B${r},MAX(${across(e.extra)}),0)` : 0,
      // With five subjects and no reserved slot, count half of M without
      // replacing anything. With six, upgrade the lowest counted subject.
      half ? `=IF(C${r}>0,0,IF(COUNTIFS(${across(e.priority)},">0")=5,1,IF(AND(COUNTIFS(${across(e.priority)},">0")>=6,${e.weighted[3]}>INT(MIN(${across(e.extra)})/1000)/100000),MIN(${across(e.extra)}),0)))` : 0,
      retake.total < 1 ? `=IF(${RETAKER},${retake.total},1)` : 1,
      `=ROUND(SUM(${across(e.counted)})*G${r},3)`, "=" + complete,
      ...[plan.base, weights, weighted, forced, allowed, priority, extra, counted].flatMap(cells => cells.map(asFormula)));
  }

  emitHkust(plan, e) {
    const outer = engineRow(e.row);
    const allowed = this.caps(plan, outer, constants(1));
    const { required, weights } = this.hkust.select(plan.label, plan.steps, plan.hkust, outer);
    const forced = slots(i => Number(required.has(i)));
    this.engine.append(plan.label, 5, 0, null, null, null, 1,
      `=ROUND(SUM(${across(e.counted)}),3)`, 1,
      ...plan.base.map(asFormula), ...weights.map(asFormula),
      ...slots(i => `=ROUND(${e.base[i]}*${e.weight[i]},2)`),
      ...forced, ...allowed.map(asFormula), ...slots(() => null), ...slots(() => null),
      ...e.weighted.map(asFormula));
  }

  add(original, year) {
    const p = year === "2027" ? app.entryPolicy(original) : original;
    const label = p.jupas_code + " " + year;
    const constraints = p.calculation_constraints;
    for (const c of constraints) {
      if (!SUPPORTED.has(c.type)) throw new Error(`Unexpected scoring rule for ${label}: ${c.type}`);
    }
    const hkust = constraints.find(c => c.type === "hkust_weighted_best");
    const base = [...this.points.add(label + " points", (s, g) => basePoints(p, s, g))];
    // The two sittings share one position. Count only the better recognised
    // grade on this programme's own scale, retaining CSD when tied.
    const csd = base[SLOT.CSD];
    const ls = allowedLS(p, base[SLOT.LS]);
    base[SLOT.CSD] = `IF(${csd}>=${ls},${csd},0)`;
    base[SLOT.LS] = `IF(${ls}>${csd},${ls},0)`;
    const plan = {
      base,
      ordinary: hkust ? null : this.weights.add(label + " weights", defaultWeights(p, year)),
      bestOf: p["best_of_weights_" + year] ?? [], target: app.getTargetCount(p, year, constraints),
      constraints, hkust, steps: p.hkust_formula_steps, city: p.institution === "CityUHK",
      bonusOnly: !!p.apl_bonus_only, apl: !!p.apl_policy && p.apl_policy !== "none" && !p.apl_advisory_only,
      aplMax: p.apl_max ?? 1, langMax: p.category_c_max ?? 1, retake: retakePolicy(p),
    };
    const key = JSON.stringify(plan);
    if (!this.cache.has(key)) {
      const row = this.engine.next;
      const local = engineRow(row, null);
      if (hkust) this.emitHkust({ ...plan, label }, local);
      else this.emitGeneric({ ...plan, label }, local);
      this.cache.set(key, engineRow(row));
    }
    return this.cache.get(key);
  }
}
