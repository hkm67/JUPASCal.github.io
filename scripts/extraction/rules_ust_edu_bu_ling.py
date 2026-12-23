"""Assemble 2027 admission rules and their distinct 2026 comparison bases."""
from copy import deepcopy

from admission_cycle import ROOT, read
import eduhk_2027
import hkbu_2027
import hkust_2027
import lingu_2027


SOURCES = {"HKUST": hkust_2027, "EdUHK": eduhk_2027, "HKBU": hkbu_2027, "LingnanU": lingu_2027}
REG = read(ROOT / "data/raw/subjects.canonical.json")
CORE = {
    "CHINESE LANGUAGE": "chi", "ENGLISH LANGUAGE": "eng", "MATHEMATICS COMPULSORY PART": "math",
    "CITIZENSHIP AND SOCIAL DEVELOPMENT": "csd",
}


def _core(details):
    requirements = details["requirements"]
    subjects = requirements["programme_core"] or requirements["general_core"]
    return {CORE[s["subject"].partition(" Note")[0]]:
            "A" if s["min_level"] == "Attained" else s["min_level"] for s in subjects}


def _check_electives(code, detail, minimum):
    """Check the names and levels against JUPAS, preserving institutional OR logic.

    JUPAS flattens alternative paths. For example, an HKUST programme can list
    M1/M2 as the other elective alongside a compulsory science subject.
    """
    reqs = detail["requirements"]
    rows = reqs["programme_electives"] or reqs["general_electives"]
    first = minimum["elect1"]
    second = minimum.get("elect2", first)
    grades = {r["min_level"] for r in rows}
    if grades != {first["grade"], second["grade"]}:
        raise ValueError(f"{code}: JUPAS and institutional elective grades disagree")
    names = {name for r in rows for name in r["subject"].partition(" Note")[0].split(" or ")}
    if code == "JS8507":
        if names != {"ANY 3 SUBJECTS"}:
            raise ValueError("Review EdUHK higher diploma elective count")
        return
    if "Any" in first["subjects"] or "CategoryA" in first["subjects"]:
        if "ANY 2 SUBJECTS" not in names:
            raise ValueError(f"{code}: expected two general electives in JUPAS")
        return
    if not any(name.startswith("ANY 1 SUBJECT") for name in names):
        raise ValueError(f"{code}: check the unspecified second elective")
    named = {name.split(" (")[0] for name in names if not name.startswith("ANY ")}
    expected = set()
    for subject in first["subjects"]:
        if subject in REG["math_extended"].values():
            expected.add("MATHEMATICS EXTENDED MODULE 1 OR 2")
        elif subject != "Integrated Science" and not subject.startswith("Combined Science:"):
            expected.add(subject.upper())
    if code.startswith("JS5") and "MATHEMATICS EXTENDED MODULE 1 OR 2" not in expected:
        named.discard("MATHEMATICS EXTENDED MODULE 1 OR 2")
    if code == "JS5711":
        # The HKUST calculator and admissions table include DAT. JUPAS omits
        # it from this one programme. The discrepancy is shown with the rule.
        expected.discard("DESIGN AND APPLIED TECHNOLOGY")
    if named != expected:
        raise ValueError(f"{code}: review JUPAS elective names {named ^ expected}")


def _scale(institution, year):
    # Each institution publishes its own conversion for the six languages.
    # In particular, Urdu category grades are not comparable to CEFR grades.
    if institution == "HKBU":
        european = [7, 7, 5.5, 5.5, 4]
        japanese = [7, 5.5, 4]
        korean = [7, 5.5, 5.5, 4]
        urdu = [7, 7, 7, 5.5, 4, 4, 2.5, 2.5, 1]
    elif institution == "EdUHK":
        european = [7, 6, 5, 4, 3]
        japanese = [7, 5, 4]
        korean = [7, 6, 5, 4]
        urdu = [7, 7, 7, 6, 5, 5, 4, 3, 2]
    elif institution == "LingnanU":
        european = [7, 7, 6, 5, 4]
        japanese = [7, 5, 4]
        korean = [7, 6, 5, 4]
        urdu = [7, 7, 7, 6, 5, 4]
        if year == 2026:
            urdu += [3, 2, 1]
    else:
        raise ValueError(f"No conversion table for {institution}")
    other = {}
    for subject in REG["category_c"]:
        lang = subject.partition(":")[0]
        if lang == "Japanese":
            other[subject] = dict(zip(["N1", "N2", "N3"], japanese))
        elif lang == "Korean":
            other[subject] = dict(zip(["Grade 6", "Grade 5", "Grade 4", "Grade 3"], korean))
        elif lang == "Urdu":
            other[subject] = dict(zip(["A++", "A+", "A", "B++", "B+", "B", "C", "D", "E"], urdu))
        elif lang in {"French", "German", "Spanish"}:
            other[subject] = dict(zip(["C2", "C1", "B2", "B1", "A2"], european))
        else:
            raise ValueError(f"Review new Category C subject {lang}")
    return {
        "category_a": {"5**": 7, "5*": 6, "5": 5, "4": 4, "3": 3, "2": 2, "1": 1, "A": 0},
        "category_c_by_language": other,
    }


def build(roster, details, review, baseline):
    result = {}
    for institution, source in SOURCES.items():
        codes = {c for c, p in roster.items() if p["institution"] == institution}
        programmes = source.programmes_2027()
        if codes != programmes.keys():
            raise ValueError(f"{institution} roster and score rules differ: {codes ^ programmes.keys()}")
        for code in sorted(codes):
            args = (code, programmes[code], _core(details[code]), review[code])
            if institution == "LingnanU":
                record = source.rules(*args, baseline)
            else:
                record = source.rules(*args)
            _check_electives(code, details[code], record["min_requirements_2027"])
            if institution != "HKUST":
                for year in (2026, 2027):
                    record[f"formula_{year}"] = "Best 5"
                    record[f"formula_{year}_id"] = "best5"
                    record.setdefault(f"best_of_weights_{year}", [])
                record["calculation_constraints"] = []
                record["entry_constraints"] = []
                record["score_conversion_table"] = _scale(institution, review[code]["scoring_basis_year"])
                current_scale = _scale(institution, 2027)
                if current_scale != record["score_conversion_table"]:
                    record["entry_score_conversion_table"] = current_scale
            record.setdefault("review_flags", [])
            result[code] = deepcopy(record)
    return result
