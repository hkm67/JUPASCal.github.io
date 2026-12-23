// Test each permitted admission pattern, then the programme-wide conditions.
// For two pools the matching problem has three capacity checks: either pool
// alone and their union. This is the min-cut test for subject → pool edges
// with unit subject capacities and programme caps at the category nodes.
// In particular, an unrestricted pool cannot consume the only science subject.
import { app, LANGUAGES, LS, SLOT, SLOTS } from "./app_2027.mjs";
import { addr, allowedLS, asFormula, Grid, joinSum, RETAKER, SAME_APL, TOP_GRADES } from "./tables_2027.mjs";

const CORES = { chi: SLOT.Chi, eng: SLOT.Eng, math: SLOT.Math, csd: SLOT.CSD };

function countAvailable(pool, bLimit, cLimit) {
  // M1/M2, four A electives, two ApL courses and four other languages.
  const counts = pool.slice(3, 8);
  if (bLimit) counts.push(`MIN(IF(${SAME_APL},1,${bLimit}),${pool[8]}+${pool[9]})`);
  if (cLimit) counts.push(`MIN(${cLimit},${joinSum(LANGUAGES.map(i => pool[i]))})`);
  return joinSum(counts);
}

export class Eligibility {
  constructor(points) {
    this.points = points;
    this.patterns = new Grid("入學要求", ["First use", "Chinese", "English", "Math", "CSD",
      "Need 1", "Need 2", "Match 1", "Match 2", "Union", "Eligible"]);
    this.cache = new Map();
    this.gates = new Grid("Gates", ["Code", "Pattern 1", "Pattern 2", "Pattern 3", "Pattern 4",
      "Repeaters", "Min score", "Required 5**", "Patterns", "Sitting", "Score", "5** count", "Eligible"]);
  }

  pattern(p, req) {
    const core = Object.entries(CORES).map(([field, i]) => {
      if (!req[field]) return "1";
      const accepted = this.points.add("Level " + req[field], (s, g) => s === LS && field === "csd"
        ? app.liberalStudiesPass(p, g) : app.compareGrades(g, req[field], p));
      return field === "csd" ? `MAX(${accepted[i]},${allowedLS(p, accepted[SLOT.LS])})` : accepted[i];
    });
    const pools = [req.elect1, req.elect2];
    const counts = pools.map(group => group?.count ?? 0);
    const accepted = pools.map((group, i) => {
      if (!group) return Array(SLOTS.length).fill("0");
      return this.points.add(`${p.jupas_code} X${i + 1}`, (s, g) =>
        !app.CORE_SUBJECTS.includes(s) && s !== LS && app.electiveCanTake(group, s, g, p));
    });
    // For example Lingnan can count two ApL grades towards the score, but
    // still requires at least one academic elective to qualify.
    const bLimit = p.apl_eligibility_max ?? p.apl_max ?? 1;
    const cLimit = p.category_c_eligibility_max ?? p.category_c_max ?? 1;
    const capacity = pool => countAvailable(pool, bLimit, cLimit);
    const union = accepted[0].map((cell, i) => `MAX(${cell},${accepted[1][i]})`);
    const key = JSON.stringify([core, counts, accepted, bLimit, cLimit]);
    if (!this.cache.has(key)) {
      const r = this.patterns.next;
      const total = accepted[0] === accepted[1] || !req.elect2 ? "H" + r : capacity(union);
      this.patterns.append(p.jupas_code, ...core.map(asFormula), ...counts,
        "=" + capacity(accepted[0]), "=" + capacity(accepted[1]), "=" + total,
        `=--AND(MIN(B${r}:E${r})=1,H${r}>=F${r},I${r}>=G${r},J${r}>=F${r}+G${r})`);
      this.cache.set(key, addr(this.patterns.sheet, "K", r));
    }
    return this.cache.get(key);
  }

  add(programme, entryScore) {
    const p = app.entryPolicy(programme);
    const req = app.entryRequirements(p);
    const accepted = [req, ...req.alternatives ?? []].map(rule => "=" + this.pattern(p, rule));
    if (accepted.length > 4) throw new Error("Review additional admission patterns for " + p.jupas_code);
    while (accepted.length < 4) accepted.push(null);
    const gate = p.extra_eligibility ?? {};
    if (gate.top_grade && gate.top_grade !== "5**") throw new Error("Unexpected top grade " + gate.top_grade);
    const r = this.gates.next;
    this.gates.append(p.jupas_code, ...accepted, Number(!p.retake?.excludes_repeaters), gate.min_total ?? 0,
      gate.min_top_grade_count ?? 0, `=MAX(B${r}:E${r})=1`, `=OR(F${r}=1,NOT(${RETAKER}))`,
      `=${entryScore}>=G${r}`, `=${TOP_GRADES}>=H${r}`, `=--AND(I${r}:L${r})`);
    return addr(this.gates.sheet, "M", r);
  }
}
