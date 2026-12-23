import { memo, useEffect, useRef, useState } from "react";
import { APL_GRADES, APL_SLOTS, CAT_A_SUBJECTS, CAT_B_LEGACY, CAT_B_SUBJECTS, CAT_C_SUBJECTS, CORE_SUBJECTS, CSD_GRADES, CSD_SUBJECT, DSE_GRADES, LANGUAGE_SLOTS, LS_SUBJECT, M12_SUBJECT, M1_SUBJECT, M2_SUBJECT, courseIdentity, cycle } from "../lib/subjects";
import { categoryCLevelOptions } from "../lib/categoryC";
import { localizedShortSubject, localizedSubject, localizedSubjectChip } from "../lib/subjectsI18n";
import { useLang, type Lang } from "../lib/i18n";
import { MOBILE_MEDIA_QUERY } from "../lib/useMediaQuery";
import type { StudentGrades } from "../types/jupas";
import "./GradeInput.css";


type Props = {
  grades: StudentGrades;
  onChange: (grades: StudentGrades) => void;
  onReset: () => void;
  // HKDSE retaker: canonical names of subjects the candidate retook, and a
  // setter. Drives the retake / repeater penalty (CUHK + HKU). Optional so
  // non-retaker callers (and older code paths) can omit it.
  retakenSubjects?: string[];
  onRetakenChange?: (subjects: string[]) => void;
  // View mode: disables every grade button + elective select and hides
  // the Reset/Done footer actions. Users can still scroll through the
  // panel to see what the shared profile has entered.
  readOnly?: boolean;
  // Console only: tapping anywhere on the header (title + summary pills), not
  // just the Done/Edit button, toggles the collapse. Off for the mobile stepper.
  headerToggles?: boolean;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
};

const ELECTIVE_SLOTS = ["elective-1", "elective-2", "elective-3", "elective-4"];
const currentApL = CAT_B_SUBJECTS.filter(s => !CAT_B_LEGACY.has(s));
const earlierApL = CAT_B_SUBJECTS.filter(s => CAT_B_LEGACY.has(s));

// The subjects the candidate has actually entered a grade for, in display order
// (cores, extended maths, electives, Cat-C language, ApL). Used by the retaker
// checklist — you can only retake a subject you sat, so nothing else is offered.
function enteredSubjectList(grades: StudentGrades): string[] {
  const out: string[] = [];
  const push = (subject?: string) => {
    if (subject && grades[subject] && grades[subject] !== "U" && !out.includes(subject)) out.push(subject);
  };
  for (const subject of CORE_SUBJECTS) push(subject);
  if (cycle >= 2027) push(LS_SUBJECT);
  // Extended maths is stored under the specific module key that holds the grade.
  push(M1_SUBJECT);
  push(M2_SUBJECT);
  push(M12_SUBJECT);
  for (const slot of ELECTIVE_SLOTS) push(grades[`${slot}:subject`]);
  for (const slot of LANGUAGE_SLOTS) push(grades[`${slot}:subject`]);
  for (const slot of APL_SLOTS) push(grades[`${slot}:subject`]);
  return out;
}

// ApL results are long ("Attained with Distinction (II)"); the calculator stores
// the full value but the grade buttons show a compact tier. (II) is the higher
// distinction (→ DSE Level 4), (I) the lower (→ Level 3), "Attained" the bare pass.
const APL_GRADE_LABELS: Record<string, string> = {
  "Attained with Distinction (II)": "Dist II",
  "Attained with Distinction (I)": "Dist I",
  "Attained": "Att",
  "U": "U",
};

// Even tighter form for the grade-summary pill (one value cell, no wrapping room).
const APL_SUMMARY_LABELS: Record<string, string> = {
  "Attained with Distinction (II)": "D2",
  "Attained with Distinction (I)": "D1",
  "Attained": "At",
  "U": "U",
};

export const GradeInput = memo(({ grades, onChange, onReset, retakenSubjects = [], onRetakenChange, readOnly = false, headerToggles = false, collapsed: controlledCollapsed, onCollapsedChange }: Props) => {
  const { t, lang } = useLang();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = controlledCollapsed ?? internalCollapsed;
  const [isStuck, setIsStuck] = useState(false);
  const [showLegacy, setShowLegacy] = useState(false);
  const legacyOpen = showLegacy || Boolean(grades[LS_SUBJECT]);
  const sentinelRef = useRef<HTMLDivElement>(null);

  function setCollapsed(next: boolean | ((current: boolean) => boolean)) {
    const value = typeof next === "function" ? next(collapsed) : next;
    if (controlledCollapsed === undefined) setInternalCollapsed(value);
    onCollapsedChange?.(value);
  }

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsStuck(!entry.isIntersecting),
      { threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);
  const slotSubjects = ELECTIVE_SLOTS.map((slot) => grades[`${slot}:subject`] || "");
  const overlappingSciences = hasScienceOverlap(slotSubjects);
  const languages = LANGUAGE_SLOTS.map(slot => grades[`${slot}:subject`] || "");
  const electiveCount = [...ELECTIVE_SLOTS, ...LANGUAGE_SLOTS, ...APL_SLOTS].filter(slot => gradeForSlot(grades, slot)).length;

  // Retaker checklist. `retakerExpanded` lets the user open the section before
  // ticking anything; it's also implicitly open whenever any subject is marked.
  const [retakerExpanded, setRetakerExpanded] = useState(false);
  const enteredSubjects = enteredSubjectList(grades);
  const retakenSet = new Set(retakenSubjects);
  const retakerOn = retakerExpanded || retakenSubjects.length > 0;

  // Prune retaken subjects the candidate no longer has a grade for (cleared a
  // grade, switched M1↔M2, or changed an elective) so stale marks never linger
  // in the profile / share URL. The length guard stops a re-render loop.
  useEffect(() => {
    if (!onRetakenChange) return;
    const entered = new Set(enteredSubjectList(grades));
    const pruned = retakenSubjects.filter((subject) => entered.has(subject));
    if (pruned.length !== retakenSubjects.length) onRetakenChange(pruned);
  }, [grades, retakenSubjects, onRetakenChange]);

  function toggleRetaker() {
    if (retakerOn) {
      setRetakerExpanded(false);
      onRetakenChange?.([]);
    } else {
      setRetakerExpanded(true);
    }
  }

  function toggleRetakenSubject(subject: string) {
    if (!onRetakenChange) return;
    onRetakenChange(
      retakenSet.has(subject)
        ? retakenSubjects.filter((s) => s !== subject)
        : [...retakenSubjects, subject],
    );
  }

  function setGrade(subject: string, grade: string) {
    const next = { ...grades };
    if (grade) next[subject] = grade;
    else delete next[subject];
    onChange(cleanGradeState(next));
  }

  function setElective(slot: string, subject: string, grade: string) {
    const next = { ...grades };
    const previousSubject = next[`${slot}:subject`];
    if (previousSubject) delete next[previousSubject];
    if (subject) {
      next[`${slot}:subject`] = subject;
      if (grade) next[subject] = grade;
    } else {
      delete next[`${slot}:subject`];
      // Clear a row without leaving earlier empty slots ahead of later results.
      const group = slot.startsWith("cat-c") ? LANGUAGE_SLOTS : APL_SLOTS;
      for (let i = group.indexOf(slot); i >= 0 && i + 1 < group.length; i++) {
        const following = `${group[i + 1]}:subject`;
        if (!next[following]) break;
        next[`${group[i]}:subject`] = next[following];
        delete next[following];
      }
    }
    onChange(cleanGradeState(next));
  }

  // Extended-maths (M1/M2) is one input with a module toggle. The grade is stored
  // under the SPECIFIC module so the calculator applies that module's weight (some
  // programmes weight M1 and M2 differently, e.g. CityU JS1200). `m12:module`
  // persists the toggle even before a grade is entered; legacy data stored under
  // the combined M12 subject is read as M1.
  const extModule = grades["m12:module"] || (grades[M2_SUBJECT] ? M2_SUBJECT : M1_SUBJECT);
  const extGrade = grades[extModule] || (extModule === M1_SUBJECT ? grades[M12_SUBJECT] : "") || "";

  function writeExtMath(module: string, grade: string) {
    const next = { ...grades };
    delete next[M1_SUBJECT];
    delete next[M2_SUBJECT];
    delete next[M12_SUBJECT]; // collapse any legacy combined entry to a single source
    next["m12:module"] = module; // persist the chosen module even before a grade
    if (grade) next[module] = grade;
    onChange(cleanGradeState(next));
  }

  function reset() {
    onReset();
    setShowLegacy(false);
    setCollapsed(false);
    if (window.matchMedia?.(MOBILE_MEDIA_QUERY).matches) {
      document.querySelector(".grade-panel")?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  function finishMobileEntry() {
    setCollapsed(true);
  }

  return (
    <section className={`panel grade-panel${collapsed ? " mobile-collapsed" : ""}${readOnly ? " is-readonly" : ""}`} aria-label={t("grade.ariaPanel")}>
      <div ref={sentinelRef} aria-hidden="true" className="sticky-sentinel" />
      <div
        className={`${isStuck ? "panel-heading is-stuck" : "panel-heading"}${headerToggles ? " is-tappable" : ""}`}
        onClick={headerToggles ? () => setCollapsed((c) => !c) : undefined}
      >
        <div className="step-title-content">
          <p className="eyebrow">{t("grade.eyebrow")}</p>
          <h2>{t("grade.title")}</h2>
        </div>
        <div className="grade-actions">
          <button
            className="ghost-button mobile-collapse-toggle"
            type="button"
            onClick={(event) => { event.stopPropagation(); setCollapsed(!collapsed); }}
          >
            {collapsed ? t("grade.edit") : t("grade.done")}
          </button>
        </div>
        <GradeTitleSummary grades={grades} />
      </div>

      <div className="grade-panel-body">
        <h3 className="grade-section-title">{t("grade.core")}</h3>
        <div className="grade-grid">
          {CORE_SUBJECTS.map((subject) => (
            <div className="field" key={subject}>
              <span className="field-head">
                {localizedSubject(subject, lang)}
                {cycle >= 2027 && subject === CSD_SUBJECT && !readOnly && !grades[LS_SUBJECT] && (
                  <button type="button" className="legacy-toggle" aria-expanded={legacyOpen}
                    aria-label={t("grade.legacy")} onClick={() => setShowLegacy(!showLegacy)}>
                    {legacyOpen ? "−" : "+"} {t("grade.sum.ls")}
                  </button>
                )}
              </span>
              <GradeButtons
                value={grades[subject] || ""}
                grades={subject === CSD_SUBJECT ? CSD_GRADES.filter(Boolean) : DSE_GRADES.filter(Boolean)}
                disabled={readOnly}
                onChange={(grade) => setGrade(subject, grade)}
              />
            </div>
          ))}
          {cycle >= 2027 && legacyOpen && (
            <div className="field ls-field">
              <span>{t("grade.legacy")}</span>
              <GradeButtons value={grades[LS_SUBJECT] || ""} grades={DSE_GRADES.filter(Boolean)}
                disabled={readOnly} onChange={(grade) => setGrade(LS_SUBJECT, grade)} />
              <small className="muted">{t("grade.legacyHint")}</small>
            </div>
          )}
          <div className="field">
            <span className="field-head">
              {t("grade.mathExt")}
              <span className="ext-math-toggle" role="radiogroup" aria-label={t("grade.extModule")}>
                {[["M1", M1_SUBJECT], ["M2", M2_SUBJECT]].map(([label, module]) => (
                  <button
                    key={module}
                    type="button"
                    role="radio"
                    aria-checked={extModule === module}
                    className={extModule === module ? "ext-module active" : "ext-module"}
                    disabled={readOnly}
                    onClick={() => writeExtMath(module, extGrade)}
                  >
                    {label}
                  </button>
                ))}
              </span>
            </span>
            <GradeButtons
              value={extGrade}
              grades={DSE_GRADES.filter(Boolean)}
              disabled={readOnly}
              onChange={(grade) => writeExtMath(extModule, grade)}
            />
          </div>
        </div>

        <hr className="grade-section-divider" />

        <div className="elective-block">
          <h3>{t("grade.electives")}</h3>
          {ELECTIVE_SLOTS.map((slot, index) => {
            const subject = grades[`${slot}:subject`] || "";
            return (
              <div className="elective-row" key={slot}>
                <select
                  aria-label={t("grade.electiveAria", { n: index + 1 })}
                  value={subject}
                  disabled={readOnly}
                  onChange={(event) => setElective(slot, event.target.value, subject ? grades[subject] || "" : "")}
                >
                  <option value="">{t("grade.elective", { n: index + 1 })}</option>
                  {CAT_A_SUBJECTS.map((option) => (
                    <option key={option} value={option} disabled={slotSubjects.includes(option) && option !== subject}>{localizedSubject(option, lang)}</option>
                  ))}
                </select>
                <GradeButtons
                  value={subject ? grades[subject] || "" : ""}
                  grades={DSE_GRADES.filter(Boolean)}
                  disabled={readOnly || !subject}
                  compact
                  onChange={(grade) => setElective(slot, subject, grade)}
                />
              </div>
            );
          })}

          {LANGUAGE_SLOTS.map((slot, index) => {
            const subject = languages[index];
            if (index && !subject && (!languages[index - 1] || readOnly)) return null;
            const label = t("grade.catCLang") + (index ? ` ${index + 1}` : "");
            return (
              <div className="elective-row" key={slot}>
                <select aria-label={label} value={subject} disabled={readOnly}
                  onChange={(event) => {
                    const selected = event.target.value;
                    const grade = grades[subject];
                    setElective(slot, selected, categoryCLevelOptions(selected).includes(grade) ? grade : "");
                  }}>
                  <option value="">{label}</option>
                  {CAT_C_SUBJECTS.map(s => (
                    <option key={s} value={s} disabled={s !== subject && languages.includes(s)}>
                      {localizedShortSubject(s, lang)}
                    </option>
                  ))}
                </select>
                <GradeButtons value={grades[subject] || ""} grades={categoryCLevelOptions(subject)}
                  disabled={readOnly || !subject} compact fit onChange={(grade) => setElective(slot, subject, grade)} />
              </div>
            );
          })}

          {APL_SLOTS.map((slot, index) => {
            const subject = grades[`${slot}:subject`] || "";
            if (index && !subject && (!grades["cat-b:subject"] || readOnly)) return null;
            const label = t(index ? "grade.aplSecond" : "grade.catBApl");
            const other = grades[index ? "cat-b:subject" : "cat-b-2:subject"];
            const option = (s: string) => (
              <option key={s} value={s} disabled={!!other && courseIdentity(s) === courseIdentity(other)}>
                {localizedSubject(s, lang)}
              </option>
            );
            return (
              <div className="elective-row" key={slot}>
                <select aria-label={label} value={subject} disabled={readOnly}
                  onChange={(event) => setElective(slot, event.target.value, grades[subject] || "")}>
                  <option value="">{label}</option>
                  {currentApL.map(option)}
                  {earlierApL.length > 0 && <optgroup label={t("grade.aplPrevious")}>{earlierApL.map(option)}</optgroup>}
                </select>
                <GradeButtons value={grades[subject] || ""} grades={APL_GRADES.filter(Boolean)}
                  labels={APL_GRADE_LABELS} disabled={readOnly || !subject} compact fit
                  onChange={(grade) => setElective(slot, subject, grade)} />
              </div>
            );
          })}
        </div>
        {overlappingSciences && (
          <p className="warning elective-limit science-overlap" role="status">
            {t("grade.scienceOverlap")}{" "}
            <a href="https://admissions.hkmu.edu.hk/ug/jupas/" target="_blank" rel="noopener noreferrer">
              {t("grade.hkmuCalculator")} ↗
            </a>
          </p>
        )}
        {cycle >= 2027 && electiveCount > 4 && (
          <p className="warning elective-limit" role="status">
            {t("grade.electiveLimit")}{" "}
            <a href="https://www.hkeaa.edu.hk/en/hkdse/assessment/subject_information/category_c_subjects/faq2025/q4.html"
              target="_blank" rel="noopener noreferrer">{t("grade.examRules")} ↗</a>
          </p>
        )}
        {onRetakenChange || retakenSubjects.length ? (
          <>
            <hr className="grade-section-divider" />
            <div className="retake-block">
              <label className="retake-toggle">
                <input
                  type="checkbox"
                  className="retake-toggle-box"
                  checked={retakerOn}
                  disabled={readOnly || (!retakerOn && enteredSubjects.length === 0)}
                  onChange={toggleRetaker}
                />
                <span className="retake-toggle-text">{t("grade.retake.toggle")}</span>
                {retakenSubjects.length > 0 ? (
                  <em className="retake-count">{t("grade.retake.summary", { n: retakenSubjects.length })}</em>
                ) : null}
              </label>
              {retakerOn ? (
                <div className="retake-body">
                  <p className="retake-hint">{t("grade.retake.hint")}</p>
                  {enteredSubjects.length === 0 ? (
                    <p className="retake-empty">{t("grade.retake.none")}</p>
                  ) : (
                    <div className="retake-table" role="group" aria-label={t("grade.retake.pickAria")}>
                      {enteredSubjects.map((subject) => (
                        <label key={subject} className={retakenSet.has(subject) ? "retake-row checked" : "retake-row"}>
                          <span className="retake-row-name">{localizedSubject(subject, lang)}</span>
                          <input
                            type="checkbox"
                            className="retake-row-box"
                            checked={retakenSet.has(subject)}
                            disabled={readOnly}
                            onChange={() => toggleRetakenSubject(subject)}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </>
        ) : null}
        {readOnly ? null : (
          <div className="grade-footer-actions">
            <button className="grade-reset-button" type="button" onClick={reset}>
              {t("grade.reset")}
            </button>
            <button className="done-button" type="button" onClick={finishMobileEntry}>
              {t("grade.done")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
});

const GradeButtons = memo(({
  value,
  grades,
  labels,
  disabled = false,
  compact = false,
  fit = false,
  onChange,
}: {
  value: string;
  grades: string[];
  // Optional display override: button shows labels[grade], onChange still emits
  // the full grade value (used for ApL's long result names).
  labels?: Record<string, string>;
  disabled?: boolean;
  compact?: boolean;
  fit?: boolean;
  onChange: (grade: string) => void;
}) => {
  return (
    <div className={`${compact ? "grade-buttons compact" : "grade-buttons"}${fit ? " is-fit" : ""}`} role="radiogroup">
      {grades.map((grade) => (
        <button
          key={grade}
          type="button"
          className={value === grade ? "grade-chip active" : "grade-chip"}
          disabled={disabled}
          role="radio"
          aria-checked={value === grade}
          onClick={() => onChange(value === grade ? "" : grade)}
        >
          {labels?.[grade] ?? grade}
        </button>
      ))}
    </div>
  );
});

function cleanGradeState(grades: StudentGrades) {
  const next = { ...grades };
  for (const [key, value] of Object.entries(next)) {
    if (!value) delete next[key];
  }
  return next;
}

export function GradeTitleSummary({ grades }: { grades: StudentGrades }) {
  const { t, lang } = useLang();
  // Show additional electives and qualifications only when a subject is
  // selected. The summary wraps as the student adds more results.
  const showIfPicked = (slot: string) => Boolean(grades[`${slot}:subject`]);
  // Extended-maths pill reflects the chosen module (M1 / M2) once a grade is
  // entered; with no grade it stays the generic M1/2 label (the module toggle
  // alone doesn't specialise the pill).
  const extMod = grades["m12:module"] || (grades[M2_SUBJECT] ? M2_SUBJECT : M1_SUBJECT);
  const extGrade = grades[extMod] || grades[M12_SUBJECT];
  const extLabel = extGrade ? (extMod === M2_SUBJECT ? "M2" : "M1") : t("grade.sum.m12");
  const items: Array<{ key: string; label: string; grade?: string }> = [
    { key: "Chi", label: t("grade.sum.chi"), grade: grades["Chinese Language"] },
    { key: "Eng", label: t("grade.sum.eng"), grade: grades["English Language"] },
    { key: "Math", label: t("grade.sum.math"), grade: grades["Mathematics (Compulsory Part)"] },
    { key: "CSD", label: t("grade.sum.csd"), grade: grades[CSD_SUBJECT] },
    ...(cycle >= 2027 && grades[LS_SUBJECT] ? [{ key: "LS", label: t("grade.sum.ls"), grade: grades[LS_SUBJECT] }] : []),
    { key: "M1/2", label: extLabel, grade: extGrade },
    ...electiveItem(grades, "elective-1", "E1", lang),
    ...electiveItem(grades, "elective-2", "E2", lang),
    ...(showIfPicked("elective-3") ? electiveItem(grades, "elective-3", "E3", lang) : []),
    ...(showIfPicked("elective-4") ? electiveItem(grades, "elective-4", "E4", lang) : []),
    ...LANGUAGE_SLOTS.filter(showIfPicked).map((slot, i) => ({
      key: slot, label: t("grade.sum.lang") + (showIfPicked("cat-c-2") ? i + 1 : ""),
      grade: gradeForSlot(grades, slot),
    })),
    ...APL_SLOTS.filter(showIfPicked).map((slot, i) => ({
      key: slot, label: t("grade.sum.apl") + (showIfPicked("cat-b-2") ? i + 1 : ""),
      grade: aplGradeLabel(gradeForSlot(grades, slot)),
    })),
  ];

  return (
    <div className="grade-title-summary" aria-label={t("grade.summaryAria")}>
      {items.map(({ key, label, grade }) => (
        <span className={grade ? "grade-summary-cell filled" : "grade-summary-cell"} key={key}>
          <b className={label.length > 3 ? "compact-label" : undefined}>{label}</b>
          <em>{grade || "-"}</em>
        </span>
      ))}
    </div>
  );
}

function electiveItem(grades: StudentGrades, slot: string, placeholder: string, lang: Lang) {
  const subject = grades[`${slot}:subject`];
  // When a subject is picked, surface its compact chip form (Bio/生物, …) so a
  // glance at the summary tells you which electives are populated. Empty slots
  // fall back to E1/E2/E3/E4.
  const label = subject ? localizedSubjectChip(subject, lang) : placeholder;
  return [{ key: slot, label, grade: subject ? grades[subject] : undefined }];
}

function gradeForSlot(grades: StudentGrades, slot: string) {
  const subject = grades[`${slot}:subject`];
  return subject ? grades[subject] : undefined;
}

// HKEAA Regulation 2.3 restricts overlapping sciences in one examination.
// A profile can also contain grades from several sittings.
function hasScienceOverlap(subjects: string[]) {
  const combined = subjects.filter(s => s.startsWith("Combined Science:"));
  const single = subjects.filter(s => ["Biology", "Chemistry", "Physics"].includes(s));
  return combined.length > 1 ||
    (subjects.includes("Integrated Science") && single.length + combined.length > 0) ||
    single.some(s => combined.some(c => c.includes(s)));
}

// Compact the long ApL result name for the summary pill (D2 / D1 / At).
function aplGradeLabel(grade: string | undefined): string | undefined {
  return grade ? APL_SUMMARY_LABELS[grade] ?? grade : undefined;
}
