import json
import re
from decimal import Decimal, ROUND_HALF_UP
from functools import cache
from pathlib import Path

CAT_C_SUBJECTS = {
    "French: Advanced Diploma of French Language Studies / Diploma of French Language Studies",
    "German: Goethe-Certificate",
    "Japanese: Japanese-Language Proficiency Test",
    "Korean: Test of Proficiency in Korean II",
    "Spanish: Diploma of Spanish as a Foreign Language",
    "Urdu: Urdu (International)",
}

POLICIES = {
    "CityUHK": {
        "japanese": {"A": 7, "B": 5.5, "C": 4},
        "korean": {"A": 7, "B": 5.5, "C": 4, "D": 3},
        "french": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "german": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "spanish": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "urdu": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
    },
    "HKBU": {
        "japanese": {"A": 7, "B": 5.5, "C": 4},
        "korean": {"A": 7, "B": 5.5, "C": 5.5, "D": 4},
        "french": {"A": 7, "B": 5.5, "C": 4},
        "german": {"A": 7, "B": 5.5, "C": 4},
        "spanish": {"A": 7, "B": 5.5, "C": 4},
        "urdu": {"A": 7, "B": 5.5, "C": 4, "D": 2.5, "E": 1},
    },
    "PolyU": {
        "japanese": {"A": 8.5, "B": 5.5, "C": 3},
        "korean": {"A": 8.5, "B": 7, "C": 4, "D": 3},
        "french": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
        "german": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
        "spanish": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
    },
    "CUHK": {
        "japanese": {"A": 7, "B": 5.5, "C": 4},
        "korean": {"A": 7, "B": 5.5, "C": 4, "D": 3},
        "french": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "german": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "spanish": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
        "urdu": {"A": 7, "B": 5.5, "C": 4, "D": 3, "E": 3},
    },
    "HKUST": {
        "japanese": {"A": 8.5, "B": 5.5, "C": 3},
        "korean": {"A": 8.5, "B": 5.5, "C": 4, "D": 3},
        "french": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
        "german": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
        "spanish": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
        "urdu": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
    },
    "HKU": {
        "japanese": {"A": 8.5, "B": 7, "C": 4},
        "korean": {"A": 8.5, "B": 7, "C": 5.5, "D": 4},
        "french": {"A": 8.5, "B": 7, "C": 5.5, "D": 4},
        "german": {"A": 8.5, "B": 7, "C": 5.5, "D": 4},
        "spanish": {"A": 8.5, "B": 7, "C": 5.5, "D": 4},
        "urdu": {"A": 8.5, "B": 7, "C": 5.5, "D": 4, "E": 3},
    },
    "LingnanU": {
        "japanese": {"A": 7, "B": 5, "C": 4},
        "korean": {"A": 7, "B": 6, "C": 5, "D": 4},
        "french": {"A": 7, "B": 6, "C": 5, "D": 4},
        "german": {"A": 7, "B": 6, "C": 5, "D": 4},
        "spanish": {"A": 7, "B": 6, "C": 5, "D": 4},
        "urdu": {"A": 7, "B": 6, "C": 5, "D": 4},
    },
    "EdUHK": {
        "japanese": {"A": 7, "B": 5, "C": 4},
        "korean": {"A": 7, "B": 6, "C": 5, "D": 4},
        "french": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
        "german": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
        "spanish": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
        "urdu": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
    },
}

HKMU_STYLE = {
    "japanese": {"A": 7, "B": 5, "C": 4},
    "korean": {"A": 7, "B": 6, "C": 5, "D": 4},
    "french": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
    "german": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
    "spanish": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
    "urdu": {"A": 7, "B": 6, "C": 5, "D": 4, "E": 3},
}

SHUE_YAN_LEVEL_2_POLICY = {
    "japanese": {"A": 2, "B": 2},
    "korean": {"A": 2, "B": 2, "C": 2},
    "french": {"A": 2, "B": 2, "C": 2},
    "german": {"A": 2, "B": 2, "C": 2},
    "spanish": {"A": 2, "B": 2, "C": 2},
    "urdu": {"A": 2, "B": 2, "C": 2},
}

SSSDP_SCORE_POLICIES = {
    "JSSU": HKMU_STYLE,
    "JSSA": HKMU_STYLE,
    "JSSV": HKMU_STYLE,
    "JSST": HKMU_STYLE,
}

EXACT_POLICIES = {
    "CityUHK": {
        "japanese": {"N1": 7, "N2": 5.5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 5.5, "GRADE 4": 4, "GRADE 3": 3},
        "french": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "german": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "spanish": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 5.5, "B+": 5.5, "B": 4, "C": 4, "D": 3, "E": 3},
    },
    "HKBU": {
        "japanese": {"N1": 7, "N2": 5.5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 5.5, "GRADE 4": 5.5, "GRADE 3": 4},
        "french": {"C2": 7, "C1": 7, "B2": 5.5, "B1": 5.5, "A2": 4},
        "german": {"C2": 7, "C1": 7, "B2": 5.5, "B1": 5.5, "A2": 4},
        "spanish": {"C2": 7, "C1": 7, "B2": 5.5, "B1": 5.5, "A2": 4},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 5.5, "B+": 4, "B": 4, "C": 2.5, "D": 2.5, "E": 1},
    },
    "PolyU": {
        "japanese": {"N1": 8.5, "N2": 5.5, "N3": 3},
        "korean": {"GRADE 6": 8.5, "GRADE 5": 7, "GRADE 4": 4, "GRADE 3": 3},
        "french": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
        "german": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
        "spanish": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
    },
    "CUHK": {
        "japanese": {"N1": 7, "N2": 5.5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 5.5, "GRADE 4": 4, "GRADE 3": 3},
        "french": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "german": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "spanish": {"C2": 7, "C1": 5.5, "B2": 4, "B1": 3, "A2": 3},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 5.5, "B+": 5.5, "B": 5.5, "C": 4, "D": 3, "E": 3},
    },
    "HKUST": {
        "japanese": {"N1": 8.5, "N2": 5.5, "N3": 3},
        "korean": {"GRADE 6": 8.5, "GRADE 5": 5.5, "GRADE 4": 4, "GRADE 3": 3},
        "french": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
        "german": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
        "spanish": {"C2": 8.5, "C1": 7, "B2": 5.5, "B1": 4, "A2": 3},
        "urdu": {"A++": 8.5, "A+": 7, "A": 7, "B++": 5.5, "B+": 4, "B": 3, "C": 3, "D": 2, "E": 1},
    },
    "HKU": {
        "japanese": {"N1": 8.5, "N2": 7, "N3": 4},
        "korean": {"GRADE 6": 8.5, "GRADE 5": 7, "GRADE 4": 5.5, "GRADE 3": 4},
        "french": {"C2": 8.5, "C1": 8.5, "B2": 7, "B1": 5.5, "A2": 4},
        "german": {"C2": 8.5, "C1": 8.5, "B2": 7, "B1": 5.5, "A2": 4},
        "spanish": {"C2": 8.5, "C1": 8.5, "B2": 7, "B1": 5.5, "A2": 4},
        "urdu": {"A++": 8.5, "A+": 8.5, "A": 8.5, "B++": 7, "B+": 5.5, "B": 4, "C": 3, "D": 2, "E": 1},
    },
    "LingnanU": {
        "japanese": {"N1": 7, "N2": 5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 6, "GRADE 4": 5, "GRADE 3": 4},
        "french": {"C2": 7, "C1": 7, "B2": 6, "B1": 5, "A2": 4},
        "german": {"C2": 7, "C1": 7, "B2": 6, "B1": 5, "A2": 4},
        "spanish": {"C2": 7, "C1": 7, "B2": 6, "B1": 5, "A2": 4},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 6, "B+": 5, "B": 4, "C": 3, "D": 2, "E": 1},
    },
    "EdUHK": {
        "japanese": {"N1": 7, "N2": 5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 6, "GRADE 4": 5, "GRADE 3": 4},
        "french": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "german": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "spanish": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 6, "B+": 5, "B": 5, "C": 4, "D": 3, "E": 2},
    },
    "HKMU": {
        "japanese": {"N1": 7, "N2": 5, "N3": 4},
        "korean": {"GRADE 6": 7, "GRADE 5": 6, "GRADE 4": 5, "GRADE 3": 4},
        "french": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "german": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "spanish": {"C2": 7, "C1": 6, "B2": 5, "B1": 4, "A2": 3},
        "urdu": {"A++": 7, "A+": 7, "A": 7, "B++": 6, "B+": 5, "B": 5, "C": 4, "D": 3, "E": 2},
    },
}

def is_category_c_subject(subject):
    return subject in CAT_C_SUBJECTS

def category_c_language(subject):
    if subject.startswith("French:"): return "french"
    if subject.startswith("German:"): return "german"
    if subject.startswith("Spanish:"): return "spanish"
    if subject.startswith("Japanese:"): return "japanese"
    if subject.startswith("Korean:"): return "korean"
    if subject.startswith("Urdu:"): return "urdu"
    return None

def score_policy_for(programme):
    institution = programme.get("institution")
    code = programme.get("jupas_code", "")
    if institution == "HKMU":
        return HKMU_STYLE
    if institution != "SSSDP":
        return POLICIES.get(institution)
    if code.startswith("JSSY"):
        return SHUE_YAN_LEVEL_2_POLICY
    for prefix, policy in SSSDP_SCORE_POLICIES.items():
        if code.startswith(prefix):
            return policy
    return None

def exact_score_policy_for(programme):
    institution = programme.get("institution")
    code = programme.get("jupas_code", "")
    if institution != "SSSDP":
        return EXACT_POLICIES.get(institution)
    if code.startswith("JSSY"):
        return {
            "japanese": {"N1": 2, "N2": 2},
            "korean": {"GRADE 6": 2, "GRADE 5": 2, "GRADE 4": 2},
            "french": {"C2": 2, "C1": 2, "B2": 2},
            "german": {"C2": 2, "C1": 2, "B2": 2},
            "spanish": {"C2": 2, "C1": 2, "B2": 2},
            "urdu": {"A++": 2, "A+": 2, "A": 2, "B++": 2, "B+": 2, "B": 2, "C": 2},
        }
    for prefix in ("JSSU", "JSSA", "JSSV", "JSST"):
        if code.startswith(prefix):
            return EXACT_POLICIES["HKMU"]
    return None

_EUROPEAN_GRADES = dict(zip("ABCDE", ("C2", "C1", "B2", "B1", "A2")))
_LEGACY_GRADES = {
    "french": _EUROPEAN_GRADES, "german": _EUROPEAN_GRADES, "spanish": _EUROPEAN_GRADES,
    "japanese": {"A": "N1", "B": "N2", "C": "N3"},
    "korean": {"A": "GRADE 6", "B": "GRADE 5", "C": "GRADE 4", "D": "GRADE 3"},
}


def category_c_base_points(programme, subject, grade, fallback_table):
    if not is_category_c_subject(subject):
        return None
    if programme.get("category_c_policy") in ("none", "score_excluded"):
        return 0
    language = category_c_language(subject)
    normalized = str(grade or "").strip().upper()
    if not language or not normalized or normalized == "U":
        return 0
    override = programme.get("score_conversion_table", {}).get("category_c_by_language", {}).get(subject)
    if override is not None:
        # Exact grades, including literal Urdu letters, take priority over
        # aliases from plans created before the language-specific picker.
        points = {key.upper(): value for key, value in override.items()}
        if normalized not in points:
            normalized = _LEGACY_GRADES.get(language, {}).get(normalized, normalized)
        return points.get(normalized, 0)
    exact_policy = exact_score_policy_for(programme)
    exact_language_policy = exact_policy.get(language) if exact_policy else None
    if exact_language_policy is not None and normalized in exact_language_policy:
        return exact_language_policy.get(normalized, 0)
    policy = score_policy_for(programme)
    language_policy = policy.get(language) if policy else None
    if language_policy is not None:
        return language_policy.get(normalized, 0)
    return fallback_table.get(normalized, 0)

@cache
def _hkust_subjects():
    path = Path(__file__).resolve().parents[2] / "data/raw/subjects.canonical.json"
    registry = json.loads(path.read_text(encoding="utf-8"))
    modules = registry["math_extended"]
    aliases = {
        "Mathematics Compulsory Part": registry["core"][2],
        "Mathematics Extended Part (Calculus and Statistics) - Module 1": modules["module_1"],
        "Mathematics Extended Part (Algebra and Calculus) - Module 2": modules["module_2"],
        modules["combined"]: modules["module_1"],
    }
    # CSD is an entrance requirement only. Registry order breaks scoring ties.
    categories = dict.fromkeys(registry["core"][:3], "Core")
    categories.update(dict.fromkeys(modules.values(), "Category A"))
    for letter in "abc":
        categories.update(dict.fromkeys(registry["category_" + letter], "Category " + letter.upper()))
    return categories, aliases, (set(modules.values()), set(registry["category_b"]), set(registry["category_c"]))


@cache
def _hkust_cents(points, weight):
    # The university rounds each contribution before choosing the best allocation.
    value = Decimal(str(points)) * Decimal(str(weight)) * 100
    return int(value.to_integral_value(rounding=ROUND_HALF_UP))


def _hkust_score(subject_scores, programme, bonus):
    """Maximise the ordered pools and sixth-subject bonus together, in cents."""
    categories, aliases, single_result_groups = _hkust_subjects()
    rows = {aliases.get(s["subject"], s["subject"]): s for s in subject_scores
            if s["grade"] and s["grade"] != "U"}
    candidates = [s for s in categories if s in rows]
    for name in candidates:
        row = rows[name]
        if categories[name] == "Category B":
            level = {"ATTAINED WITH DISTINCTION (I)": 3, "ATTAINED WITH DISTINCTION (II)": 4}
            row["base_points"] = (level.get(str(row["grade"]).strip().upper(), 0)
                                  if programme["apl_policy"] == "any" else 0)
        row.update(weight=1, weighted_points=row["base_points"])

    def base(name):
        return rows[name]["base_points"]

    # The calculator has one result each for M1/M2, ApL and other languages.
    # An entered ApL result counts towards the six rows even if worth zero.
    for group in single_result_groups:
        members = [s for s in candidates if s in group]
        if len(members) > 1:
            best = max(members, key=base)
            candidates = [s for s in candidates if s not in group or s == best]
    steps = programme["hkust_formula_steps"]
    required = {aliases.get(s["subject"], s["subject"]): s["weight"]
                for s in steps if s["type"] == "required"}
    remaining = [s for s in candidates if s not in required]
    rate = bonus["max_attainable_weighting"] * bonus["bonus_percentage"] / 100
    bonus_allowed = bonus["bonus_eligible_categories"] if len(candidates) > bonus["subject_count"] else ()

    def options(step):
        allowed = {aliases.get(s, s) for s in step["subject_filter"]}
        weights = {aliases.get(s, s): group["weight"] for group in step["weights"] for s in group["subjects"]}
        return {s: weights.get(s, 1) for s in remaining
                if (not allowed or s in allowed) and categories[s] in step["eligible_categories"]}

    def allocate(pools, available):
        if not pools:
            extra = max((s for s in available if categories[s] in bonus_allowed and base(s) >= 3),
                        key=base, default=None)
            return (_hkust_cents(base(extra), rate), [(extra, rate, True)]) if extra else (0, [])
        results = []
        for name, weight in pools[0].items():
            if name in available:
                total, picks = allocate(pools[1:], [s for s in available if s != name])
                results.append((_hkust_cents(base(name), weight) + total, [(name, weight, False), *picks]))
        # An unfillable science slot stays empty instead of taking an arts subject.
        return max(results, key=lambda x: x[0]) if results else allocate(pools[1:], available)

    branches = next((s["options"] for s in steps if s["type"] == "better_of"),
                    [[s for s in steps if s["type"] == "best_from_pool"]])
    # Sparse profiles visit only as many pool positions as there are remaining rows.
    results = (allocate([options(s) for s in branch[:len(remaining)]], remaining) for branch in branches)
    total, picks = max(results, key=lambda x: x[0])
    selected = []
    fixed = [(s, w, False) for s, w in required.items() if s in candidates]
    for name, weight, extra in fixed + picks:
        row = rows[name]
        points = _hkust_cents(base(name), weight)
        if name in required:
            total += points
        row.update(used=True, weight=weight, weighted_points=points / 100,
                   is_best_of=name not in required and not extra, is_bonus=extra,
                   bonus_value=f"+{weight:g}x" if extra else "")
        selected.append(row)
    return {"final_score": total / 100, "selected": selected, "all_scores": subject_scores}


def calculate_programme_score(student_grades, programme, year="2025"):
    """
    Calculates the score for a specific programme and returns a detailed breakdown.
    year: "2025" or "2026" (determines which weights/formula to use)
    """
    if str(year) == "2026":
        programme = dict(programme)
        if "entry_category_c_policy" in programme:
            programme["category_c_policy"] = programme["entry_category_c_policy"]
        if "entry_constraints" in programme:
            programme["calculation_constraints"] = programme["entry_constraints"]
    weights = programme.get(f"subject_weights_{year}", {})
    best_of_pools = programme.get(f"best_of_weights_{year}", [])
    formula_id = programme.get(f"formula_{year}_id")
    conv_table = programme.get("score_conversion_table", {}).get("category_a", {})
    cat_c_table = programme.get("score_conversion_table", {}).get("category_c", {})
    constraints = programme.get("calculation_constraints", [])
    
    subject_scores = []
    
    # 1. Process Flat Weights
    for subj, grade in student_grades.items():
        if is_category_c_subject(subj):
            base_points = category_c_base_points(programme, subj, grade, cat_c_table) or 0
        else:
            base_points = conv_table.get(str(grade).strip(), 0)
        weight = weights.get(subj, 1.0)
        
        subject_scores.append({
            "subject": subj,
            "grade": grade,
            "base_points": base_points,
            "weight": weight,
            "weighted_points": base_points * weight,
            "used": False,
            "is_best_of": False,
            "is_bonus": False,
            "bonus_value": ""
        })

    for constraint in constraints:
        if constraint["type"] == "hkust_weighted_best":
            return _hkust_score(subject_scores, programme, constraint)

    # 2. Handle Best-Of Pools (e.g. M1 or M2 x 2.0)
    for pool in best_of_pools:
        pool_cands = [s for s in subject_scores if s["subject"] in pool["subjects"]]
        pool_cands.sort(key=lambda x: x["weighted_points"], reverse=True)
        for i in range(min(pool["count"], len(pool_cands))):
            cand = pool_cands[i]
            if pool["weight"] > cand["weight"]:
                cand["weight"] = pool["weight"]
                cand["weighted_points"] = cand["base_points"] * cand["weight"]
                cand["is_best_of"] = True

    # 3. Handle Max Weighted Subjects Constraint (e.g. CUHK Science)
    for c in constraints:
        if c["type"] == "best_of_math_extended_or_category_c":
            choices = [s for s in subject_scores if is_category_c_subject(s["subject"])
                       or s["subject"].startswith("Mathematics Extended Part")]
            for other in sorted(choices, key=lambda s: s["weighted_points"], reverse=True)[1:]:
                other["used"] = True
        if c["type"] == "max_weighted_subjects":
            order = ("weight", "weighted_points")
            if c.get("order") == "weighted_score":
                order = ("weighted_points", "weight", "base_points")
            subject_scores.sort(key=lambda x: tuple(x[k] for k in order), reverse=True)
            weighted_count = 0
            for s in subject_scores:
                if s["weight"] > 1.0:
                    if weighted_count < c["limit"]:
                        weighted_count += 1
                    else:
                        s["weight"] = 1.0
                        s["weighted_points"] = s["base_points"]
                        s["is_best_of"] = False

    # 4. Handle Compulsory Subjects
    compulsory = []
    compulsory_pools = []
    for c in constraints:
        if c["type"] == "compulsory_subjects":
            compulsory = c["subjects"]
        if c["type"] == "compulsory_subject_pool":
            compulsory_pools.append(c)

    # 5. Selection Logic (Best N)
    selected_subjects = []
    target_count = 5
    has_bonus = any(c["type"] in ["bonus_6th", "additional_bonus_6th"] for c in constraints)
    has_bonus7 = any(c["type"] == "bonus_7th" for c in constraints)

    if formula_id == "best4":
        target_count = 4
    elif formula_id == "best6" or has_bonus7:
        target_count = 6
    elif formula_id == "best5" or has_bonus:
        target_count = 5
    else:
        f_text = str(programme.get(f"formula_{year}", ""))
        if "Best 6" in f_text or "3 Core + 3 Elective" in f_text or "4 Core + 2 Elective" in f_text:
            target_count = 6
        elif "Best 5" in f_text or "3 Core + 2 Elective" in f_text:
            target_count = 5
        elif "6" in f_text and "5" not in f_text:
            target_count = 6

    # A. Compulsory individual subjects first
    for s in subject_scores:
        if s["subject"] in compulsory:
            s["used"] = True
            selected_subjects.append(s)
            
    # B. Compulsory pools (Pick best N from pool)
    reserved = 0
    for pool in compulsory_pools:
        pool_cands = sorted([s for s in subject_scores if s["subject"] in pool["subjects"] and not s["used"]], key=lambda x: x["weighted_points"], reverse=True)
        if pool.get("reserve"):
            reserved += max(0, pool["count"] - len(pool_cands))
        for i in range(min(pool["count"], len(pool_cands))):
            cand = pool_cands[i]
            cand["used"] = True
            selected_subjects.append(cand)
    
    # C. Fill remaining with best weighted scores
    remaining = [s for s in subject_scores if not s["used"]]
    polyu = any(c["type"] == "additional_bonus_6th" or c.get("polyu_style") for c in constraints)
    remaining.sort(key=lambda x: (x["weighted_points"], polyu and x["base_points"] < 3), reverse=True)

    for s in remaining:
        if len(selected_subjects) + reserved >= target_count: break
        
        # Mutual Exclusivity Check
        is_conflict = False
        for c in constraints:
            if c["type"] == "maths_m1m2_as_one" and "Mathematics" in s["subject"]:
                if any("Mathematics" in x["subject"] for x in selected_subjects):
                    is_conflict = True
        
        if not is_conflict:
            s["used"] = True
            selected_subjects.append(s)

    # 6. Post-Selection Bonus
    for c in constraints:
        # Generic Multiplier-based (HKU/PolyU)
        slots = {"bonus_6th": 5, "additional_bonus_6th": 5, "bonus_7th": 6}
        if c["type"] in slots and len(selected_subjects) + reserved == slots[c["type"]]:
            bonus_cand = sorted([s for s in subject_scores if not s["used"]
                                 and (not polyu or s["base_points"] >= 3)],
                                key=lambda x: x["weighted_points"], reverse=True)
            if bonus_cand:
                bc = bonus_cand[0]
                multiplier = c.get("multiplier", 0.1)
                bc["weight"] *= multiplier
                bc["weighted_points"] *= multiplier
                bc.update({"used": True, "is_bonus": True, "bonus_value": f"+{multiplier}x"})
                selected_subjects.append(bc)
        
    final_score = sum(s["weighted_points"] for s in selected_subjects)
    
    return {
        "final_score": final_score,
        "selected": selected_subjects,
        "all_scores": subject_scores
    }

if __name__ == "__main__":
    with open("data/processed/JUPAS_2026_Unified_Data.json") as f:
        data = json.load(f)
    
    # Test JS6468 (HKU Nursing)
    js6468 = [x for x in data if x["jupas_code"] == "JS6468"][0]
    grades = {"Chinese Language": "5*", "English Language": "5", "Mathematics (Compulsory Part)": "4", "Geography": "5", "History": "5", "Biology": "4", "Citizenship and Social Development": "A"}
    
    result = calculate_programme_score(grades, js6468)
    print("JS6468 Score: " + str(result["final_score"]))
    for s in result["selected"]:
        print("  " + s["subject"] + ": " + str(s["grade"]) + " (" + str(s["base_points"]) + ") x " + str(s.get("weight", 1.0)) + " bonus=" + s.get("bonus_value", "") + " = " + str(s["weighted_points"]))
