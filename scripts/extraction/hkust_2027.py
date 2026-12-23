"""Read HKUST's archived calculator as data and reconcile it with JUPAS.

The config names the *cohort* year. In the 2027 entry calculator it is 2026.
The scoring strategy for each programme contains positional weights, including
the alternative paths for finance programmes. A flat subject map loses these.
"""
import json
import re

from admission_cycle import REFERENCE, ROOT, read
import hkust_js_extract as js


CALCULATOR = "https://join.hkust.edu.hk/admissions/jupas"
REQUIREMENTS = "https://join.hkust.edu.hk/docs/ADMISSIONS%20REQUIREMENTS%20AND%20SCORE%20FORMULAE.pdf"
CONVERSION = "https://join.hkust.edu.hk/docs/JUPAS%20conversion%20of%20score.pdf"
REGISTRY = read(ROOT / "data/raw/subjects.canonical.json")
EXTENDED = REGISTRY["math_extended"]
ALIASES = {
    "Mathematics Compulsory Part": REGISTRY["core"][2],
    "Mathematics Extended Part (Calculus and Statistics) - Module 1": EXTENDED["module_1"],
    "Mathematics Extended Part (Algebra and Calculus) - Module 2": EXTENDED["module_2"],
    "M1": EXTENDED["module_1"],
    "M2": EXTENDED["module_2"],
}


def _canonical(name):
    name = ALIASES.get(name, name)
    if name not in REGISTRY["core"] + REGISTRY["category_a"] + list(EXTENDED.values()):
        raise ValueError(f"Unrecognised subject in HKUST calculator: {name}")
    return name


def _scale(catalogue):
    scores = catalogue["scores"]
    if scores["core_subject"] != scores["elective_subject"]:
        raise ValueError("Separate HKUST core and elective conversion tables need review")
    lang = {}
    for subject in REGISTRY["category_c"]:
        key = "other_language_subject_" + subject.partition(":")[0].lower()
        lang[subject] = {
            level.replace("Level ", "Grade "): float(row["value"])
            for row in scores[key] for level in row["level"].split(", ")
        }
        if key.endswith("_urdu"):
            # Both annual PDF conversion tables give D=2 and E=1. The online
            # picker stops at C, the minimum for use as an elective or bonus.
            lang[subject].update(D=2, E=1)
    return {
        "category_a": {**{r["level"]: float(r["value"]) for r in scores["core_subject"]}, "A": 0},
        "category_c_by_language": lang,
    }


def _strategy(calc, letter, programme):
    code = programme["jcode"]
    # JS5712 inherits JS5812. Resolve inherited classes before using the 2026
    # parser, which only knew about a fixed list of scoring base classes.
    inherited = dict(re.findall(r"class (\w+) extends (\w+)\{\}", calc))
    if letter in inherited:
        letter = inherited[letter]
    body, parent = js.extract_class_body(calc, letter)
    if not body or parent != "t":
        raise ValueError(f"{code}: unexpected HKUST scoring class")
    picks = js.parse_required_picks(body)
    loops, better = js.parse_permutation_loops(body)
    # The 2027 bundle has no trailing break on the bonus switch case. The
    # legacy parser intentionally returns just the three regular slots.
    bonuses = re.findall(r"scoreBonusItem\(\w+,(\[[^\]]+\])", body)
    bonus_categories = programme["extra_subject_bonus_category"]
    if (len(picks) != 2 or len(loops) != (2 if better else 1)
            or any([slot["slot"] for slot in loop] != [0, 1, 2] for loop in loops)
            or len(bonuses) != len(loops)
            or any(json.loads(categories) != bonus_categories for categories in bonuses)):
        raise ValueError(f"{code}: check HKUST regular and bonus slots")
    for pick in picks:
        pick["subject"] = _canonical(pick["subject"])
    for loop in loops:
        for slot in loop:
            slot["subject_filter"] = list(map(_canonical, slot["subject_filter"]))
            for group in slot["weights"]:
                group["subjects"] = list(map(_canonical, group["subjects"]))
            if slot["categories"] not in (["Core", "Category A"], ["Core", "Category A", "Category C"]):
                raise ValueError(f"{code}: unexpected eligible categories")
    return js.build_formula_steps(code, picks, loops, better)


def _formula(p):
    def label(name, multiplier):
        return name if multiplier == "x1" else name + " x " + multiplier[1:]

    # Keep full alternatives but strip footnotes. Step tables carry all weights.
    tail = p["otherSubjects"].split("<span>", 1)[0]
    tail = re.sub(r"<sup>.*?</sup>|▲", "", tail)
    tail = " ".join(re.sub(r"<[^>]+>", " ", tail).split())
    return " + ".join([label("English", p["engMultiplier"]),
                       label(p["secondMultiplierSubject"], p["secondMultiplier"]), tail])


def _extract(path, cohort):
    text = path.read_text(encoding="utf-8")
    calc = js.extract_calc_section(text)
    classes = js.extract_code_to_class_map(calc)
    config = js.extract_global_config(text)
    if config.get("year") != str(cohort) or config["bonus_percentage"] != 5:
        raise ValueError(f"{path}: verify HKUST calculator vintage and bonus")
    scale = _scale(config)
    programmes = {}
    for p in config["programmes"]:
        code = p["jcode"]
        if code in programmes:
            raise ValueError(f"Duplicate HKUST code {code}")
        steps = _strategy(calc, classes[code], p)
        required = {s["subject"]: s["weight"] for s in steps if s["type"] == "required"}
        categories = p["extra_subject_bonus_category"]
        constraints = [
            {"type": "compulsory_subjects", "subjects": list(required)},
            {"type": "hkust_weighted_best", "subject_count": p["subjectNum"],
             "max_attainable_weighting": p["max_attainable_weighting"],
             "bonus_percentage": config["bonus_percentage"], "bonus_eligible_categories": categories},
        ]
        programmes[code] = {
            "faculty": p["faculty"], "formula": _formula(p),
            "requirements": [i["level"] for i in p["requirements"]],
            "specific": p["anotherSpecifiedSubject"], "scores": p["noticesAfterCal"],
            "allow_c": code in config["validation_allowed_category_c_programmes"],
            "constraints": constraints, "steps": steps, "weights": required,
            "apl_policy": "any" if "Category B" in categories else "none",
            "score_conversion_table": scale,
        }
    return programmes


def programmes_2027():
    current = _extract(REFERENCE / "HKUST/hkust_calculator.js", 2026)
    previous = _extract(ROOT / "Reference(2026)/HKUST/hkust_calculator.js", 2025)
    if current.keys() - previous.keys() != {"JS5712"} or previous.keys() - current.keys():
        raise ValueError("Review changes to the HKUST programme roster")
    for code, old in previous.items():
        new = current[code]
        # The archived 2026 JS5901 strategy gave the three sciences weight 1.
        # Both years' requirements PDFs and the corrected current strategy give
        # them weight 2. Confirm the discrepancy is precisely this known one.
        if code == "JS5901":
            older = old["steps"][2]["weights"]
            if older != [{"subjects": ["Biology", "Chemistry", "Physics",
                                        "Information and Communication Technology"], "weight": 1}]:
                raise ValueError("Review the archived JS5901 strategy")
            old["steps"][2]["weights"] = [
                {"subjects": ["Biology", "Chemistry", "Physics"], "weight": 2},
                {"subjects": ["Information and Communication Technology"], "weight": 1},
            ]
        for key in ["steps", "constraints", "apl_policy", "allow_c", "score_conversion_table"]:
            if old[key] != new[key]:
                raise ValueError(f"{code}: separate the two HKUST scoring years for {key}")
    return current


def rules(code, p, core, review):
    if p["requirements"] != [core["eng"], core["chi"], core["math"], "attained", "3", "3"]:
        raise ValueError(f"{code}: HKUST requirements differ from JUPAS")
    raw = p["scores"]
    scores = None if raw["MS"] == raw["LQ"] == "NA" else {"median": float(raw["MS"]), "lq": float(raw["LQ"])}
    if scores != review["comparison"]:
        raise ValueError(f"{code}: HKUST calculator and published 2026 scores differ")
    first = ["CategoryA", EXTENDED["combined"]]
    if p["specific"].startswith("One of: "):
        first = [_canonical(x.strip()) for x in p["specific"][8:].split("/")]
    elif p["specific"] != "No specific subject requirements":
        raise ValueError(f"{code}: review requirement {p['specific']}")
    record = {
        "faculty": p["faculty"], "score_conversion_table": p["score_conversion_table"],
        "min_requirements_2027": {
            **core, "elect1": {"count": 1, "subjects": first, "grade": "3"},
            "elect2": {"count": 1, "subjects": ["Any"], "grade": "3"},
        },
        "formula_2026": p["formula"], "formula_2027": p["formula"],
        "formula_2026_id": "best5", "formula_2027_id": "best5",
        "subject_weights_2026": p["weights"], "subject_weights_2027": p["weights"],
        "best_of_weights_2026": [], "best_of_weights_2027": [],
        "calculation_constraints": p["constraints"], "entry_constraints": p["constraints"],
        "hkust_formula_steps": p["steps"], "apl_policy": p["apl_policy"],
        "apl_bonus_only": p["apl_policy"] == "any",
        "evidence": [REQUIREMENTS, CALCULATOR, CONVERSION], "review_flags": [],
    }
    if not p["allow_c"]:
        record["category_c_policy"] = "elective_cat_a_only"
    if code == "JS5711":
        record["review_flags"].append(
            "HKUST accepts Design and Applied Technology as the required elective. "
            "The JUPAS table omits it. Confirm with HKUST if relying on this route."
        )
    return record
