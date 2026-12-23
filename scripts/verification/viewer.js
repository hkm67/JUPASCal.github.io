// Browser script embedded into the single-file report by render.mjs.
"use strict";
const el = id => document.getElementById(id);
const { stats, rows } = JSON.parse(el("data").textContent);
const b = stats.boundaries;
const fmt = value => value.toLocaleString("en-US");
const escapeText = text => String(text ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const url = (path, label = "Source") => /^https:\/\//.test(path ?? "")
  ? `<a href="${escapeText(path)}" target="_blank" rel="noreferrer">${label} ↗</a>`
  : escapeText(path);
const metric = (value, label, hint) => `<div class="metric">${label}<strong class="num">${fmt(value)}</strong><small>${hint}</small></div>`;
const line = (value, label) => `<div><b>${fmt(value)}</b><span class="label">${label}</span></div>`;
const list = items => items.map(note => `<p>${escapeText(note)}</p>`).join("");
const marks = pairs => `<div class="tiles">${pairs.map(([subject, grade]) =>
  `<span>${escapeText(subject)} <b>${escapeText(grade)}</b></span>`).join("")}</div>`;
const ratio = ([seen, total]) => `${fmt(seen)} / ${fmt(total)}`;
const title = `${stats.cycle} programme verification`;
document.title = `JUPAS Cal · ${title}`;
el("title").textContent = title;
el("build").textContent = stats.suite.toUpperCase() + "   /   " + stats.version;
el("status").textContent = stats.passed ? "Recorded checks passed" : "Review required";
el("status").classList.toggle("alert", !stats.passed);
el("metrics").innerHTML =
  metric(rows.length, "Programmes", fmt(b.patterns) + " entry routes") +
  metric(stats.profiles, "Profile samples", fmt(stats.distinctProfiles) + " distinct profiles") +
  metric(stats.pairs, "Profile comparisons", fmt(stats.seeds.length) + (stats.seeds.length === 1 ? " seed" : " seeds") + " · both orders") +
  metric(b.independentCases, "Targeted examples", fmt(b.independentlyChecked) + " programmes");
const names = { random: "General", threshold: "Near cutoffs", high: "High grades", ties: "Ties", retake: "Retakes", unusual: "Uncommon" };
const sampleTable = `<table id="samples" aria-label="Profile samples by group">
  <thead><tr><th scope="col">Test group</th><th scope="col">Samples</th><th scope="col">Distinct</th></tr></thead>
  <tbody>${Object.entries(stats.groups).map(([group, n]) => {
    const distinct = stats.distinctByGroup[group];
    return `<tr><th scope="row">${escapeText(names[group] ?? group)}</th><td>${fmt(n)}</td>
      <td><span aria-hidden="true" class="track"><i style="width:${100 * distinct / n}%"></i></span>${fmt(distinct)}</td></tr>`;
  }).join("")}</tbody></table>`;
if (stats.missing.length) {
  el("scope").querySelector("summary").textContent += " · " + stats.missing.length +
    (stats.missing.length === 1 ? " check omitted" : " checks omitted");
}
el("methods").innerHTML =
  (stats.missing.length ? `<p><b>Missing or outdated checks.</b> Run
  ${stats.missing.map(command => "<code>" + escapeText(command) + "</code>").join(", ")} to include them.</p>` : "") +
  `<p>Each sample runs against every programme twice, reversing grade entry order. Each pair counts once.
  There were <b>${fmt(stats.differences)}</b> order differences. The sample deliberately includes unusual cases.
  It cannot estimate admission chances or exhaust every possible score.</p>` +
  sampleTable +
  `<p>We count identical grades and retaken subjects once, regardless of input order.
  A profile can appear in several groups. Across all groups, ${fmt(stats.profiles - stats.distinctProfiles)} samples repeated a profile.</p>` +
  `<p id="seeds">Seeds · ${stats.seeds.join(", ")}</p>
  <p>We also tested ${fmt(b.systematicCases)} cases at the encoded grade minima and one step below.
  The targeted examples use separate expectations from published rules or calculator results. The counts can overlap.</p>` +
  (stats.jupas ? `<p><b>${fmt(stats.jupas.checks)} JUPAS elective checks.</b> A separate reader interprets the archived entrance tables and documented exceptions.
  It tests all 229 compatible academic and module pairs at all 64 grade pairings, Japanese N1 alongside each subject, single results and no electives.
  Core grades stay at 5 with CSD attained.</p>
  <p><b>${fmt(stats.jupas.cores)} JUPAS core checks.</b> For selected elective sets, we vary Chinese, English, compulsory Maths and CSD
  across all 2,187 combinations, including missing results. Both JUPAS checks stop before score-based gates.</p>` : "") +
  (stats.sets ? `<p><b>${fmt(stats.sets.checks)} subject-set checks.</b> All 6,024 allowed sets of up to four current academic electives,
  with no module, M1 or M2 and three grade patterns, compared against a separate assignment algorithm.</p>` : "") +
  (stats.classes ? `<p><b>${fmt(stats.classes.eligibilityChecks)} threshold checks.</b> We grouped grades that meet the same requirements and checked
  every combination of groups for each set and core route. Marks that qualify for the same courses can still produce different scores.</p>` : "") +
  (stats.cohort ? `<p><b>${fmt(stats.cohort.checked)} checks of the 2026 score in both builds.</b>
  We used ${stats.cohort.profiles} profiles and kept those meeting each programme’s 2026 subject requirements.
  The two builds share ${stats.cohort.programmes} codes on this basis.
  HKU rounds individual contributions in ${fmt(stats.cohort.rounded)} differing cases.
  Tung Wah’s published comparison omits Applied Learning in ${fmt(stats.cohort.twc)}.
  We checked each difference by repeating the calculation on the matching basis.</p>` : "") +
  `<p>Subject-set and threshold checks cover academic eligibility. Separate checks address Applied Learning, retakes, other languages,
  previous qualifications and additional score gates. Only reports matching the current code and data are included.</p>`;
for (const name of [...new Set(rows.map(p => p.school))].sort()) el("school").add(new Option(name, name));
if (stats.cycle === "2027") {
  el("view").add(new Option("New programme codes", "newCode"));
  el("view").add(new Option("Recalculated benchmarks", "recalculated"));
  el("view").add(new Option("Two score formulas", "different"));
  el("view").add(new Option("Selection conflicts", "review"));
  el("view").add(new Option("Schedule pending", "pending"));
}
const filters = {
  cases: p => p.examples.length, noCases: p => !p.examples.length, absent: p => !p.benchmark,
  newCode: p => p.newCode, recalculated: p => p.reference?.year === 2027,
  different: p => p.other, review: p => p.selection === "review", pending: p => p.selection === "unpublished",
};

function scoreReference(p) {
  if (stats.cycle !== "2027") return "";
  if (!p.reference) return "<p class='muted'>No comparable 2026 score. The app omits the gap.</p>";
  const { scores, year, formula, url: source } = p.reference;
  const measures = [["uq", "Upper quartile"], ["median", "Median"], ["mean", "Mean"], ["lq", "Lower quartile"]];
  const title = year === 2027 ? "2026 results recalculated under 2027 rules" : "2026 results under 2026 rules";
  return `<details class="benchmark"><summary>${title}</summary><div>
    <div class="measure">${measures.filter(([key]) => Number.isFinite(scores[key]))
      .map(([key, label]) => line(scores[key], label)).join("")}</div>
    <p>Comparison formula · ${escapeText(formula)}</p>
    ${p.other ? "<p>The separate 2027 estimate uses different rules. The gap uses the comparison score.</p>" : ""}
    <p>${url(source, "Published scores")}</p></div></details>`;
}

function example(item, i, source) {
  const result = source ? item.actual : item.at;
  const title = source ? "Example " + (i + 1) : "Entry route " + (i + 1);
  const threshold = result?.subjectPass && !result.eligible ? " · Extra gate unmet" : "";
  const label = result ? (result.eligible ? "Eligible" : "Ineligible") + threshold : "Unresolved";
  const score = result?.score;
  const description = source
    ? `<p>Expected ${item.expected ? "eligible" : "ineligible"}${item.expectedScore != null ? ", score " + item.expectedScore : ""}.
       ${url(item.source)}</p>`
    : `<p>Each listed grade was lowered separately to check where an applicant stops qualifying.</p>`;
  return `<details><summary>${title} · ${label}${score != null ? " · " + fmt(score) + " points" : ""}</summary>
    <div>${marks(Object.entries(item.grades ?? {}))}
    ${item.retakenSubjects?.length ? `<p>Retaken · ${escapeText(item.retakenSubjects.join(", "))}</p>` : ""}
    ${description}</div></details>`;
}

function display(p) {
  if (!p) {
    el("detail").innerHTML = "<h2>No matches</h2><p>Try a different programme name or clear a filter.</p>";
    return;
  }
  const data = p.sample;
  const measured = p.weights.map(w => {
    const figures = [[w.fixed, "fixed weights"], [w.pools, "subject groups"], [w.positions, "ordered slots"]]
      .filter(([pair]) => pair[1] > 0);
    if (!figures.length) return "";
    const legacy = stats.cycle === "2026" && (w.positions[1] || p.code === "JS3160");
    return `<div class="notice"><b>${w.year} formula</b>
      <div class="measure">${figures.map(([pair, name]) => line(ratio(pair), name)).join("")}</div>
      ${legacy ? "<p>The 2026 archive also keeps older HKUST fields and retired JS3160 courses. Only active positions can be exercised.</p>" : ""}
      ${w.missed.length ? `<details><summary>Unobserved fields</summary><div>${marks(w.missed)}</div></details>` : ""}
      </div>`;
  }).join("");
  const status = p.status === "failed" || p.status === "unresolved" ? "Needs review" : p.school;
  const messages = [...(p.notes ?? []), ...p.flags];
  el("detail").innerHTML =
    `<div class="row"><span class="code">${p.code} · ${escapeText(status)}${p.newCode ? " · New code" : ""}</span>
      <span class="badge${p.benchmark ? "" : " alert"}">${p.benchmark ? (Number(stats.cycle) - 1) + " benchmark" : "No benchmark"}</span></div>
      <h2>${escapeText(p.name)}</h2>
      <p class="muted" lang="zh-Hant">${escapeText(p.zh)}</p>
      <p>${stats.cycle} entry · ${escapeText(p.formula)} ${p.url ? " · " + url(p.url, "JUPAS listing") : ""}</p>
      ${scoreReference(p)}
      <section><div class="row"><h3>Sampled profiles</h3><span class="muted">${fmt(data.differences)} order differences</span></div>
        <div class="track" aria-hidden="true"><span style="width:${100 * data.eligible / stats.profiles}%"></span></div>
        <div class="measure">${line(data.eligible, "Eligible")}${line(data.ineligible, "Ineligible")}${line(data.bonus, "Bonus applied")}${line(data.retake, "Retake deduction")}</div>
      </section>` +
    (p.cohort ? `<section class="cohort"><h3>2026 formula in both builds</h3>
      <p>${fmt(p.cohort.checked - p.cohort.rounded - p.cohort.twc)} of ${fmt(p.cohort.checked)} scores matched exactly.
      ${p.cohort.rounded ? fmt(p.cohort.rounded) + " matched after rounding each HKU contribution to cents." : ""}
      ${p.cohort.twc ? fmt(p.cohort.twc) + " matched after excluding Applied Learning as in Tung Wah’s published scores." : ""}</p>
      </section>` : "") +
    (p.source || p.classes || stats.sets ? `<section><h3>Academic eligibility</h3>
      <div class="measure">
      ${p.source ? line(p.source.eligible + p.source.ineligible, "JUPAS electives") +
        line(p.source.core.eligible + p.source.core.ineligible, "JUPAS cores") : ""}
      ${stats.sets ? line(stats.sets.profiles, "Subject-set checks") : ""}
      ${p.classes ? line(p.classes, "Threshold checks") : ""}</div>
      ${p.source ? `<details><summary>Electives used for the JUPAS core checks</summary>
        <p>For each set, we tried all 2,187 combinations of core results.</p>
        ${p.source.core.variants.map(v => marks(Object.entries(v.electives))).join("")}
        <p class="muted">Before score gates, the core checks matched ${fmt(p.source.core.eligible)} eligible and
        ${fmt(p.source.core.ineligible)} ineligible cases. The elective checks matched ${fmt(p.source.eligible)} eligible
        and ${fmt(p.source.ineligible)} ineligible cases.</p></details>` : ""}
      </section>` : "") +
    (messages.length ? `<section><h3>Source notes</h3><div class="notice caution">${list(messages)}
      ${p.selectionSources ? "<p>" + p.selectionSources.map((path, index) =>
        url(path, "Selection source " + (index + 1))).join(" · ") + "</p>" : ""}</div></section>` : "") +
    `<section><h3>Boundary tests</h3>${p.patterns.map((r, i) => example(r, i, false)).join("")}
      <h3 style="margin-top:16px">Targeted examples · ${p.examples.length}</h3>
      ${p.examples.length ? p.examples.map((r, i) => example(r, i, true)).join("")
        : "<p class='muted'>No separate example in the boundary suite for this programme.</p>"}</section>` +
    (measured ? `<section><h3>Weights observed in scoring</h3>
      <p class="muted">Observed / listed. A contribution may appear in more than one column.</p>${measured}</section>` : "");
}
let selected = location.hash.slice(1) || "JS4501";
function refresh() {
  const q = el("query").value.trim().toLowerCase(), school = el("school").value, match = filters[el("view").value];
  const visible = rows.filter(p => (!school || p.school === school) && (!match || match(p))
    && [p.code, p.name, p.zh, p.school].join(" ").toLowerCase().includes(q));
  const first = visible.find(p => p.code === selected) ?? visible[0];
  if (first) selected = first.code;
  el("count").textContent = visible.length + " of " + rows.length + " programmes";
  el("results").innerHTML = visible.map(p =>
    `<button data-code="${p.code}" aria-current="${p === first}"><span class="row"><b>${p.code}</b><small>${escapeText(p.school)}</small></span>
     <span title="${escapeText(p.name)}">${escapeText(p.name)}</span></button>`).join("");
  const active = el("results").querySelector("[aria-current=true]");
  if (active) el("results").scrollTop = active.offsetTop - el("results").firstChild.offsetTop - 75;
  display(first);
}
el("results").addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button) return;
  selected = button.dataset.code;
  el("results").querySelector("[aria-current=true]")?.setAttribute("aria-current", "false");
  button.setAttribute("aria-current", "true");
  history.replaceState(null, "", "#" + selected);
  display(rows.find(p => p.code === selected));
  if (matchMedia("(max-width:840px)").matches) el("detail").focus();
});
el("query").addEventListener("input", refresh);
el("school").addEventListener("change", refresh);
el("view").addEventListener("change", refresh);
refresh();
