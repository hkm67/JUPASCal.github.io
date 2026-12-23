// Match scored positions in the order returned by the production selector.
// Only a complete five-subject result can identify every position. The two
// branches of a better-of formula share their required core positions.
export function hkustCoverage(programme, engine) {
  const { normalizeSubjectKey, canonicalSubject, CAT_B_SUBJECTS, CAT_C_SUBJECTS, CORE_SUBJECTS } = engine;
  const name = s => canonicalSubject(normalizeSubjectKey(s));
  const steps = programme.hkust_formula_steps ?? [];
  const alternatives = steps.find(s => s.type === "better_of")?.options;
  if (!steps.length) return;

  const subjects = new Set();
  const slots = [];
  function slot(step, position, branch) {
    const required = step.type === "required";
    const filter = (required ? [step.subject] : step.subject_filter ?? []).map(name);
    const groups = required ? [{ subjects: filter, weight: step.weight ?? 1 }] : step.weights;
    const weights = {};
    for (const group of groups ?? []) {
      for (const raw of group.subjects) {
        const subject = name(raw);
        subjects.add(subject);
        if (weights[subject]) throw new Error(`${programme.jupas_code}: duplicate HKUST step weight ${raw}`);
        weights[subject] = { expected: group.weight, observed: false };
      }
    }
    for (const subject of filter) subjects.add(subject);
    const detail = { position, branch, type: step.type, weights, observed: false };
    slots.push(detail);
    function accepts(item) {
      const { subject, multiplier } = item;
      if (filter.length && !filter.includes(subject)) return false;
      const category = CORE_SUBJECTS.includes(subject) ? "Core" : CAT_B_SUBJECTS.includes(subject) ?
        "Category B" : CAT_C_SUBJECTS.includes(subject) ? "Category C" : "Category A";
      if (step.eligible_categories?.length && !step.eligible_categories.includes(category)) return false;
      return (weights[subject]?.expected ?? 1) === multiplier;
    }
    return { detail, accepts };
  }
  const required = steps.filter(s => s.type === "required").map((s, i) => slot(s, i + 1));
  const paths = (alternatives ?? [steps.filter(s => s.type === "best_from_pool")]).map((path, b) => [
    ...required, ...path.map((s, i) => slot(s, required.length + i + 1, alternatives ? b + 1 : undefined)),
  ]);
  function observe(selected) {
    const items = selected.filter(s => !s.isBonus && s.weightedScore > 0);
    if (items.length !== 5) return;
    const matches = paths.filter(path => path.length === items.length && path.every((s, i) => s.accepts(items[i])));
    if (!matches.length) throw new Error(`${programme.jupas_code}: selected weights do not match any HKUST recipe`);
    const observed = matches.length === 1 ? matches[0] : required;
    for (const [i, { detail, accepts }] of observed.entries()) {
      detail.observed = true;
      const direct = detail.weights[items[i].subject];
      if (direct) {
        direct.observed = true;
        delete direct.interchangeable;
      }
      // Deterministic tie order can always put M1 before Biology, even in
      // two identically weighted slots. Record an exchange only when BOTH
      // subjects keep the same multiplier and remain admissible after it.
      for (const [j, other] of observed.entries()) {
        const alternate = detail.weights[items[j].subject];
        if (alternate && !alternate.observed && accepts(items[j]) && other.accepts(items[i])) {
          alternate.interchangeable = true;
        }
      }
    }
  }
  return { slots, subjects, observe };
}
