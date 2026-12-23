"""2027 CityUHK, HKMU and SSSDP rules from the dated public tables.

For SSSDP, admission is by provider. A single SSSDP default would change
the number of electives, the subjects that qualify and the CSD score.
"""
import re
from functools import lru_cache

import pdfplumber

from admission_cycle import REFERENCE, ROOT, read
from provider_requirements import SCIENCE, minimum, thei_weights

REG = read(ROOT / "data/raw/subjects.canonical.json")
CHI, ENG, MATH, CSD = REG["core"]
LANGUAGES = {s.split(":")[0]: s for s in REG["category_c"]}
EDB = ("https://www.edb.gov.hk/attachment/en/curriculum-development/cross-kla-studies/"
       "applied-learning/course-information/2025-2027/Full%20Course%20List%202025-27%20Cohort_2024%201216.pdf")
HSU = "https://admission.hsu.edu.hk/undergraduate-admissions/year-1-entry/hkdse-sssdp/entrance-requirements/"
THEI = "https://thei.edu.hk/admission/general-entrance-requirements-year-1-entry/"
SYU = "https://uao.hksyu.edu/en/qualifications/dse"
TWC = "https://www.twc.edu.hk/uploads/files/admission/2027-28_Prospectus.pdf"
TWC_CALC = "https://www.twc.edu.hk/jupas_calc/"
TWC_LANG = "https://www.twc.edu.hk/uploads/files/CAT_C_2026.pdf"
UOW = "https://www.uowchk.edu.hk/study-at-uowchk/admission-requirements/"


def require(ok, message):
    if not ok:
        raise ValueError(message)


@lru_cache(maxsize=1)
def edb_clusters():
    """Read the EDB's actual merged course-cluster cells, excluding ApL Chinese."""
    out = {}
    with pdfplumber.open(REFERENCE / "EDB/ApL_courses_2025_27.pdf") as pdf:
        for page in pdf.pages[:3]:
            for area, cluster, code, name, *_ in page.extract_tables()[0][1:]:
                if area and "Applied Learning Chinese" in area:
                    break
                if cluster:
                    group = " ".join(re.search("[A-Za-z].*", cluster, re.S)[0].split())
                title = " ".join(name.replace("–", "-").split())
                # The bilingual cell starts with a Chinese title and may
                # include a footnote. "Image Design" and "Fashion Image
                # Design" are distinct courses, so compare the entire title.
                english = re.sub("^[^A-Za-z]+", "", title).rstrip(" @#^")
                require(english in REG["category_b"], f"Unknown EDB course {code}: {name}")
                out[english] = group
    require(len(out) == 52, "Review changes to the EDB 2027 list")
    return out


def exact_languages(values):
    require(values.keys() == LANGUAGES.keys(), "Check Category C language coverage")
    return {LANGUAGES[name]: {("Grade " + level if name == "Korean" else level): score
                             for level, score in grades.items()} for name, grades in values.items()}


def city_rules(row, scale, review):
    code = row["jupas_code"]
    require(row["scores_2026"] == review["comparison"] and review["scoring_basis_year"] == 2027,
            f"Check the recalculated CityUHK score for {code}")
    elective = row["elective_policy"]
    apl = elective["apl"]
    evidence = [review["score_publication"], review["basis_source"] or "https://www.cityu.edu.hk/admo/explore/teachers-corner"]
    flags = []
    subjects = "none"
    if apl:
        if "course_clusters" in apl:
            evidence.append(EDB)
            clusters = apl["course_clusters"]
            subjects = [s for s, group in edb_clusters().items()
                        if group in clusters or s == "Data Application for Business"]
            require(len(subjects) == 29, f"Check cluster recognition for {code}")
        else:
            subjects = apl["subjects"]
    if code == "JS1120":
        flags.append("The programme is subject to university approval.")
    if code == "JS1801":
        flags.append("Veterinary experience and other non-academic criteria require separate review.")
    result = {
        "min_requirements_2027": row["min_requirements_2027"],
        "calculation_constraints": row["calculation_constraints"],
        "entry_constraints": row["calculation_constraints"],
        "score_conversion_table": {"category_a": scale["category_a"],
                                   "category_c_by_language": exact_languages(scale["category_c"])},
        "apl_policy": subjects, "apl_min_level": "dist2" if apl and "Distinction I" not in apl["points"] else "dist1",
        # CityUHK permits unspecified electives from the language list.
        # The single-result rule applies to the two Maths modules.
        "apl_max": 1, "category_c_max": 4 if elective["allow_category_c"] else 0,
        "allow_m1_m2": elective["allow_m1_m2"],
        "evidence": evidence, "review_flags": flags,
    }
    if not elective["allow_category_c"]:
        result["category_c_policy"] = "none"
    for year in (2026, 2027):
        for field in ("formula", "subject_weights", "best_of_weights"):
            result[f"{field}_{year}"] = row[f"{field}_2027"]
        result[f"formula_{year}_id"] = "best5"
    return result


def hkmu_scale(data):
    languages = {lang: data["conversion"]["Ln " + ("Japan" if lang == "Japanese" else lang)]
                 for lang in LANGUAGES}
    languages["Korean"] = {k.removeprefix("G"): v for k, v in languages["Korean"].items()}
    return exact_languages(languages)


def historical_hkmu_weights(code):
    # 2026 JUPAS HKMU pp. 3–4 and SSSDP pp. 4–5. JSSU66 was unweighted.
    if code in {"JS9011", "JS9520"}:
        return {CHI: 2}
    if code in {"JS9530", "JS9540"}:
        return {ENG: 2}
    if code in {"JS9013", "JS9016", "JSSU12"}:
        return {CHI: 1.5, ENG: 1.5}
    if code in {"JS9550", "JS9560"}:
        return {CHI: 2, "Chinese Literature": 2}
    if code == "JS9580":
        return {"Child Care and Education": 2, "Child Care and Development": 2}
    if code in {"JSSU40", "JSSU50"}:
        return {s: 1.2 for s in [*SCIENCE, "Health Management and Social Care"]}
    return {}


@lru_cache(maxsize=1)
def thei_comparison_weights():
    rows = read(ROOT / "data/raw/jupas_programme_details_2026.json")
    return {r["jupas_code"]: thei_weights(r["jupas_code"], r)
            for r in rows if r["jupas_code"].startswith("JSSV")}


def provider_rules(code, details, review, hkmu, facts):
    provider = "HKMU" if code.startswith(("JS9", "JSSU")) else code[:4]
    source = [review["score_publication"]] if review["score_publication"] else []
    flags = []
    minimums = minimum(code, details)
    constraints = []
    weights = {}
    entry_weights, entry_formula, entry_constraints = None, None, None
    formula, count = "Best 5 subjects", 5
    scale = {"category_a": dict(hkmu["conversion"]["Core"])}
    scale["category_a"]["1"] = 1 if provider in {"JSSH", "JSSV", "JSSY", "JSSC"} else 0
    if provider in {"HKMU", "JSSV", "JSST", "JSSY"}:
        scale["category_a"]["A"] = 2
    if provider in {"HKMU", "JSSA", "JSSV"}:
        scale["category_c_by_language"] = hkmu_scale(hkmu)
    extra = {"apl_policy": "any", "apl_min_level": "attained", "apl_max": 2, "category_c_max": 1}
    if provider == "HKMU":
        # The calculator's Best Five loop caps ApL at two and accepts distinct
        # Category C results in all four elective positions.
        extra["category_c_max"] = 4
        row = hkmu["programmes"][code]
        source += [hkmu["source"], row["url"]]
        entry_weights = row["weights"]
        weights = historical_hkmu_weights(code)
        require(weights == entry_weights or code == "JSSU66", f"Review HKMU change {code}")
        official = row["scores_2026"]
        if code == "JSSU75":
            require(official == {"median": 17, "lq": 15} and not review["comparison"], code)
            extra["supplemental_benchmark"] = {
                "scores": official, "url": hkmu["source"], "type": "institution",
                "note": "HKMU lists the 2026 results under JSSU75. The JUPAS score table lists the same Robotics and Automation Engineering results under JS9775.",
            }
        elif official:
            require(official == review["comparison"], f"Check HKMU score {code}")
        else:
            require(code in {"JS9019", "JS9210"}, code)
    elif provider == "JSSC":
        formula, count = "Chinese + English + Mathematics + Best 1 Elective", 4
        constraints = [{"type": "compulsory_subjects", "subjects": [CHI, ENG, MATH]}]
        extra.update(apl_policy="none", category_c_policy="score_excluded")
        flags.append("Other Languages can meet the elective requirement. Chu Hai does not specify their points in the score table.")
    elif provider == "JSSA":
        if code in {"JSSA01", "JSSA03"}:
            extra.update(apl_policy="none", category_c_policy="none")
        if "bonus points" in details["requirements"]["raw_text"]:
            flags.append("A second elective may help selection. The university does not specify bonus points.")
    elif provider == "JSSV":
        source += [THEI, facts[code]["source"]]
        if code == "JSSV02":
            flags.append("THEi also lists Chinese for the Service Industry and Practical Chinese in Hospitality. Check alternative Chinese qualifications with the institution.")
        extra["apl_policy"] = facts[code]["apl_policy"]
        weights = thei_comparison_weights()[code]
        entry_weights = thei_weights(code, details, facts[code]["weights"])
        formula = "Chinese + English + Mathematics + CSD + Best 1 Elective"
        constraints = [{"type": "compulsory_subjects", "subjects": [CHI, ENG, MATH, CSD]}]
    elif provider == "JSSY":
        source.append(SYU)
        extra.update(apl_max=1, apl_min_level="dist1", apl_relevance_required=True)
        flags.append("HKSYU considers one relevant Applied Learning subject. Check course relevance with the university.")
        flags.append("HKSYU lists grade B for French, German and Spanish. This estimate uses B2. Confirm B1 results with the university.")
        if code in {"JSSY02", "JSSY03"}:
            degree = "BSc-ADS" if code == "JSSY02" else "BSc-DSEGA"
            source.append(f"https://adsci.hksyu.edu/programme/{degree}/admission-and-application")
            entry_constraints = [{"type": "compulsory_subjects", "subjects": [MATH]}]
            entry_formula = "Best 5 subjects (including Mathematics (Compulsory Part))"
            flags.append("The department gives additional consideration to Level 4 or above in M1, M2 or ICT without specifying bonus points.")
            if code == "JSSY03":
                extra["benchmark_note"] = ("HKSYU gives a reference average of 16.4 for its 2027 admissions exercise. "
                                           "The source does not identify a 2026 JUPAS intake for this new code.")
    elif provider == "JSSH":
        row = facts[code]
        source += [HSU, row["source"]]
        entry_weights = row["weights"]
        entry_formula = ("Weighted Best 5 subjects" if entry_weights else formula)
        entry_constraints = []
        if row["required"]:
            entry_constraints.append({"type": "compulsory_subjects", "subjects": row["required"]})
            entry_formula += " (including " + " and ".join(row["required"]) + ")"
        if row["default_weight"] != 1:
            extra["entry_default_weight"] = row["default_weight"]
        if not row["allow_bc"]:
            extra["entry_apl_policy"] = "none"
            extra["apl_eligibility_policy"] = "any"
            flags.append("An Applied Learning pass can meet the entrance requirement. The weighted score counts Category A and M1/M2 only.")
        else:
            entry_constraints.append({"type": "max_category_b_c", "limit": 1})
        extra.update(category_c_policy="score_excluded", apl_max=1)
        if row["mentions_previous_cycle"]:
            flags.append("HSUHK's programme page still labels its weighting table 2026–27. Confirm the current weights before applying.")
        if code == "JSSH06":
            flags.append("Interview performance can affect selection. The calculation covers the published academic score only.")
        flags.append("HSUHK accepts Other Languages for entry. Its published Best 5 scale does not give language conversion points.")
        if row["allow_bc"]:
            flags.append("The estimate maps Applied Learning results to levels 2, 3 and 4. HSUHK does not specify these conversions in the weighting table.")
    elif provider == "JSST":
        source += [TWC, TWC_CALC, TWC_LANG]
        extra["category_c_policy"] = "none"
        flags.append("Tung Wah College considers Other Languages individually. Check whether your result can count as an elective.")
        if code == "JSST03":
            flags.append("JUPAS accepts Integrated or Combined Science from 2012–2023. This estimate applies the Level 3 science minimum to those earlier subjects.")
        if code == "JSST01":
            extra.update(apl_policy="none")
        else:
            # The 2026 table lists only A plus Attained CSD. The prospectus
            # recognises ApL for the 2027 elective and JSST03 names a course.
            extra.update(apl_policy="none", entry_apl_policy="any", entry_apl_max=1)
            flags.append("Tung Wah College accepts Applied Learning for entry but gives no Applied Learning points in the 2026 score table.")
    elif provider == "JSSW":
        source += [UOW, facts[code]["source"]]
        average = facts[code]["scores_2026"]
        require(average["mean"] == review["comparison"]["admission_score"], code)
        extra.update(category_c_policy="score_excluded", apl_relevance_required=True,
                     supplemental_benchmark={"scores": average, "type": "statistic", "url": facts[code]["source"],
                                             "note": "UOWCHK identifies the JUPAS admission score as the average HKDSE score."})
        flags.append("UOWCHK lists Category A and B points and the admitted average without a full subject selection formula. Best 5 is an estimate.")
        flags.append("UOWCHK accepts M1/M2, Applied Learning or Other Languages as an elective only for a relevant discipline. Confirm that the subject is relevant before relying on this result.")
        extra["formula_estimated"] = True
    else:
        raise ValueError(f"Unrecognised provider {code}")
    return {
        "min_requirements_2027": minimums, "score_conversion_table": scale,
        "formula_2026": formula, "formula_2026_id": f"best{count}",
        "formula_2027": entry_formula or formula, "formula_2027_id": f"best{count}",
        "subject_weights_2026": weights, "subject_weights_2027": weights if entry_weights is None else entry_weights,
        "best_of_weights_2026": [], "best_of_weights_2027": [],
        "calculation_constraints": constraints, "entry_constraints": constraints if entry_constraints is None else entry_constraints,
        "evidence": list(dict.fromkeys(source)), "review_flags": flags, **extra,
    }


def build(roster, details, review, baseline):
    rows = read(REFERENCE / "CityU/CityU_2027_Data.json")
    scale = read(REFERENCE / "CityU/CityU_2027_Scale.json")
    hkmu = read(REFERENCE / "HKMU/calculator.json")
    facts = read(REFERENCE / "SSSDP/programme_facts.json")
    rules = {r["jupas_code"]: city_rules(r, scale, review[r["jupas_code"]]) for r in rows}
    for code, row in roster.items():
        if row["institution"] in {"SSSDP", "HKMU"}:
            rules[code] = provider_rules(code, details[code], review[code], hkmu, facts)
    require(set(rules) == {c for c, r in roster.items() if r["institution"] in {"CityUHK", "HKMU", "SSSDP"}}, "Provider coverage")
    return rules
