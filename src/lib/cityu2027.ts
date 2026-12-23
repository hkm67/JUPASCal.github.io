// Local preview only. The 2026 Main Round benchmarks were recalculated on this 2027 basis.
import type {
  BestOfPool, CandidateScore, Constraint, EligibilityDetail, MinRequirements, Programme, StudentGrades,
} from "../types/jupas";
import { calculateScore, checkEligibility, SLOT_BOOKKEEPING_KEY } from "./calculator";
import { canonicalCategoryBGrade, categoryBBasePoints, isCategoryBSubject } from "./categoryB";
import { categoryCBasePoints, isCategoryCSubject } from "./categoryC";
import { canonicalSubject, CAT_A_SUBJECTS, CORE_SUBJECTS, M1_SUBJECT, M2_SUBJECT, M12_SUBJECT } from "./subjects";

export type CityU2027Row = {
  jupas_code: string;
  institution: string;
  source_page: number;
  formula_2027: string;
  subject_weights_2027: Partial<Record<string, number>>;
  best_of_weights_2027: BestOfPool[];
  calculation_constraints: Constraint[];
  min_requirements_2027: MinRequirements;
  elective_policy: {
    allow_m1_m2: boolean;
    max_math_extended: number;
    allow_category_c: boolean;
    apl: null | {
      max_count: number;
      subjects?: string[];
      course_clusters?: string[];
      points: Partial<Record<string, number>>;
    };
  };
  scores_2026: { median: number; lq: number } | null;
  score_basis: string | null;
  scoring_basis_year: number;
  benchmark_year: number | null;
};

export type CityU2027Scale = {
  source_page: number;
  benchmark_year: number;
  category_a: Record<string, number>;
  category_c: Record<string, Record<string, number>>;
};

export type CityU2027Result = {
  totalScore: number | null;
  eligible: boolean | null;
  notes: string[];
  selected: CandidateScore[];
  details: EligibilityDetail[];
};

const [chi, eng, math, csd] = CORE_SUBJECTS;
const modules = [M1_SUBJECT, M2_SUBJECT];
const academic = new Set([...CORE_SUBJECTS, ...CAT_A_SUBJECTS, ...modules]);
const scienceFormula = "3 Core Subjects + 2 Elective Subjects (including at least one elective subject in Biology, Chemistry, or Physics)";
const requiredByFormula = new Map<string, string[]>([
  ["Best 5 subjects", []],
  ["Best 5 subjects (include English)", [eng]],
  ["Best 5 subjects (include Mathematics)", [math]],
  ["Best 5 subjects (include English and Mathematics)", [eng, math]],
  ["Best 5 subjects (include English, Mathematics, Biology and Chemistry)", [eng, math, "Biology", "Chemistry"]],
  ["3 core + 2 elective subjects", [chi, eng, math]],
  [scienceFormula, [chi, eng, math]],
]);

function sameSubjects(subjects: string[] | undefined, expected: string[]) {
  return subjects?.length === expected.length && expected.every(s => subjects.includes(s));
}

function supportedMinima(req: MinRequirements) {
  if (req.chi !== "3" || !["3", "5"].includes(req.eng ?? "") ||
      !["2", "3", "4"].includes(req.math ?? "") || req.csd !== "A") return false;
  return [req.elect1, req.elect2].every(pool =>
    pool?.count === 1 && pool.grade === "3" && pool.subjects.length > 0 &&
    pool.subjects.every(s => s === "Any" || CAT_A_SUBJECTS.includes(s) || modules.includes(s)));
}

// Refuse unexpected formula shapes before the shared engine can default to unrestricted Best 5.
function supported(row: CityU2027Row): row is CityU2027Row & { subject_weights_2027: Record<string, number> } {
  const req = row.min_requirements_2027;
  if (!req || !supportedMinima(req)) return false;
  const alternatives = req.alternatives ?? [];
  if (alternatives.length !== (row.jupas_code === "JS1202" ? 1 : 0) ||
      !alternatives.every(supportedMinima)) return false;
  const required = requiredByFormula.get(row.formula_2027);
  const [cores, science, extra] = row.calculation_constraints;
  if (!required || extra || row.elective_policy.max_math_extended !== 1) return false;
  if (!!cores !== (required.length > 0) || !!science !== (row.formula_2027 === scienceFormula)) return false;
  if (cores && (cores.type !== "compulsory_subjects" || !sameSubjects(cores.subjects, required))) return false;
  if (science && (science.type !== "compulsory_subject_pool" || science.count !== 1 ||
      !sameSubjects(science.subjects, ["Biology", "Chemistry", "Physics"]))) return false;
  const pools = row.best_of_weights_2027;
  if (pools.length !== (row.jupas_code === "JS1211" ? 1 : 0)) return false;
  if (pools.some(pool => pool.count !== 1 || pool.weight !== 1.5 ||
    !sameSubjects(pool.subjects, [math, ...modules]) || pool.subjects.some(s => s in row.subject_weights_2027))) return false;
  return Object.entries(row.subject_weights_2027).every(([s, w]) =>
    academic.has(s) && w !== undefined && [1, 1.25, 1.5].includes(w));
}

function unsupported(message: string): CityU2027Result {
  return { totalScore: null, eligible: null, notes: [message], selected: [], details: [] };
}

export function scoreCityU2027(row: CityU2027Row, scale: CityU2027Scale, grades: StudentGrades): CityU2027Result {
  if (row.institution !== "CityUHK" || row.scoring_basis_year !== 2027 || scale.benchmark_year !== 2026 || !supported(row)) {
    return unsupported("This formula is outside the verified CityUHK 2027 rules.");
  }
  const policy = row.elective_policy;
  const apl = policy.apl;
  // The shared engine exposes only 2025/26 input slots. Fill the latter from the
  // archived row in memory. No earlier formula, subject weights or scores enter here.
  const programme: Programme = {
    jupas_code: row.jupas_code, institution: row.institution, name_en: row.jupas_code,
    formula_2026: row.formula_2027, formula_2026_id: "best5",
    subject_weights_2026: row.subject_weights_2027, best_of_weights_2026: row.best_of_weights_2027,
    calculation_constraints: row.calculation_constraints, min_requirements_2026: row.min_requirements_2027,
    score_conversion_table: { category_a: scale.category_a }, scores_2025: {},
    apl_policy: apl?.subjects ?? "none", apl_max: apl?.max_count,
    category_c_policy: policy.allow_category_c ? undefined : "none",
  };
  const clean: StudentGrades = {};
  const notes: string[] = [];
  let liberalStudiesPass = false;
  for (const [key, value] of Object.entries(grades)) {
    if (!value || SLOT_BOOKKEEPING_KEY.test(key)) continue;
    let subject = canonicalSubject(key);
    let grade = value.trim();
    if (!grade || grade === "U") continue;
    if (subject === M12_SUBJECT) {
      const module = grades["m12:module"];
      if (!modules.includes(module) && row.subject_weights_2027[M1_SUBJECT] !== row.subject_weights_2027[M2_SUBJECT]) {
        return unsupported("Specify M1 or M2 because this programme weights them differently.");
      }
      subject = modules.includes(module) ? module : M12_SUBJECT;
    }
    if (subject === "Liberal Studies" && Object.hasOwn(scale.category_a, grade)) {
      liberalStudiesPass = scale.category_a[grade] >= 2;
      continue;
    }
    if (subject === csd) {
      if (!/^(A|Attained)$/i.test(grade)) return unsupported("Check the CSD result.");
      grade = "A";
    } else if (isCategoryCSubject(subject)) {
      if (!policy.allow_category_c) continue;
      const language = subject.split(":")[0];
      const level = grade.toUpperCase().replace(/^GRADE /, "");
      grade = language === "Korean" ? "Grade " + level : level;
      const points = scale.category_c[language]?.[level];
      if (!points || points !== categoryCBasePoints(programme, subject, grade)) {
        return unsupported("An exact verified language level is required for " + language + ".");
      }
    } else if (isCategoryBSubject(subject)) {
      if (!apl) continue;
      const result = canonicalCategoryBGrade(grade);
      if (!result) return unsupported("Check the Applied Learning grade.");
      if (result === "Attained") continue;
      if (apl.course_clusters) return unsupported("Applied Learning course cluster membership needs verification.");
      if (!apl.subjects?.includes(subject)) continue;
      const points = apl.points[result.endsWith("(II)") ? "Distinction II" : "Distinction I"];
      if (!points) continue;
      if (points !== categoryBBasePoints(programme, subject, result)) {
        return unsupported("The Applied Learning conversion needs verification.");
      }
      grade = result;
    } else if ((!academic.has(subject) && subject !== M12_SUBJECT) || subject.startsWith("Combined Science") ||
               subject === "Integrated Science" || !Object.hasOwn(scale.category_a, grade)) {
      return unsupported("Unsupported subject or qualification for " + key + ".");
    }
    if (clean[subject] && clean[subject] !== grade) return unsupported("Conflicting grades for " + subject + ".");
    clean[subject] = grade;
  }

  // One extended module can count. Both satisfy the same published pools.
  const held = [...modules, M12_SUBJECT].filter(s => clean[s]);
  const weighted = (s: string) => scale.category_a[clean[s]] *
    (row.subject_weights_2027[s === M12_SUBJECT ? M1_SUBJECT : s] ?? 1);
  held.sort((a, b) => weighted(b) - weighted(a));
  for (const s of held.slice(policy.allow_m1_m2 ? 1 : 0)) delete clean[s];
  if (liberalStudiesPass) clean[csd] = "A";
  const { eligible, details } = checkEligibility(clean, row.min_requirements_2027, programme);
  delete clean[csd];
  const { totalScore, selected } = calculateScore(clean, programme, "2026");
  // The general calculator may backfill an absent compulsory subject. A preview
  // total requires a complete five-subject selection satisfying every constraint.
  const subjects = new Set(selected.map(s => s.subject));
  const complete = subjects.size === 5 && row.calculation_constraints.every(c =>
    c.type === "compulsory_subjects" ? c.subjects!.every(s => subjects.has(s)) : c.subjects!.some(s => subjects.has(s)));
  if (!complete) notes.push("Five scored subjects including all required subjects are needed.");
  if (row.jupas_code === "JS1120") notes.push("The published programme is subject to university approval.");
  if (row.jupas_code === "JS1801") notes.push("Veterinary experience and other non-academic criteria require separate review.");
  return { totalScore: complete ? totalScore : null, eligible, notes, selected: complete ? selected : [], details };
}
