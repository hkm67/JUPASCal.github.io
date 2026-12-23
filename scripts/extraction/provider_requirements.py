"""Parse HKMU and SSSDP requirements from the JUPAS listing for the given year.

The same table format is used in 2026 and 2027. Pass a year's own archived
record, including its footnotes. Never infer the number of electives from
the number of subjects used to calculate a score.
"""
import json
from pathlib import Path
import re


REG = json.loads((Path(__file__).resolve().parents[2] / "data/raw/subjects.canonical.json").read_text(encoding="utf-8"))
M12 = REG["math_extended"]["combined"]
SCIENCE = ["Biology", "Chemistry", "Physics"]


def require(ok, code):
    if not ok:
        raise ValueError(f"Review HKMU/SSSDP requirements for {code}")


def pool(subjects=None, grade="2"):
    return {"count": 1, "grade": grade, "subjects": subjects or ["Any"]}


def minimum(code, details):
    source = details["requirements"]
    core = {row["subject"].removesuffix(" Note2"): row["min_level"] for row in source["programme_core"] or source["general_core"]}
    result = {"chi": core["CHINESE LANGUAGE"], "eng": core["ENGLISH LANGUAGE"],
              "math": core["MATHEMATICS COMPULSORY PART"], "csd": "A"}
    require(core["CITIZENSHIP AND SOCIAL DEVELOPMENT"] == "Attained" and len(core) == 4, code)
    rows = source["programme_electives"] or source["general_electives"]
    levels = {r["subject"]: r["min_level"] for r in rows}
    require(len(levels) == len(rows), code)
    if code in {"JSSU40", "JSSU50"}:
        require(levels == {"ANY 1 SUBJECT": "2", "ANY 1 SUBJECT (EXCLUDING APPLIED LEARNING, OTHER LANGUAGE)": "2"}, code)
        result.update(elect1=pool(["CategoryA", M12]), elect2=pool())
    elif code.startswith(("JS9", "JSSU")):
        require(levels == {"ANY 2 SUBJECTS": "2"}, code)
        result.update(elect1=pool(), elect2=pool())
    elif code in {"JSST03", "JSST08"}:
        grade = "3" if code == "JSST03" else "2"
        subjects = SCIENCE.copy()
        if code == "JSST03":
            require(levels.pop("HEALTH CARE PRACTICE 1") == "Attained with Distinction (I)", code)
            subjects.append("Health Care Practice")
            # Note 2 explicitly names the old A160 and A165 qualifications.
            # The structured rows omit them. All three A165 combinations
            # qualify, as distinct from the preference for a physics option.
            require(re.search(r"2012[-–]2023 HKDSE.+?A160.+?A165.+?are considered as one of the elective subjects",
                              source["raw_text"]), code)
            subjects += [s for s in REG["category_a"] if s == "Integrated Science" or s.startswith("Combined Science:")]
        require(levels == {s.upper(): grade for s in SCIENCE}, code)
        result["elect1"] = pool(subjects, grade)
    elif code in {"JSSV05", "JSSV10"}:
        require(levels == {"BIOLOGY or CHEMISTRY or PHYSICS or MATHEMATICS EXTENDED MODULE 1 OR 2": "2"}, code)
        result["elect1"] = pool([*SCIENCE, M12])
    else:
        require(len(rows) == 1 and rows[0]["subject"].startswith("ANY 1 SUBJECT") and rows[0]["min_level"] == "2", code)
        result["elect1"] = pool()
        if code in {"JSST01", "JSSA01", "JSSA03"}:
            require("Category A" in source["raw_text"], code)
            result["elect1"] = pool(["CategoryA"])
        if code.startswith("JSSH"):
            # HSUHK excludes M1/M2 as the qualifying elective, but includes
            # extended maths in the Best 5. Keep an explicit pool for entry.
            result["elect1"]["exclude_m1_m2"] = True
            result["elect1"]["note"] = "Any elective except M1/M2"
    return result


def thei_weights(code, details, institution=None):
    """The JUPAS notes can give a multiplier absent from the THEi page."""
    text = " ".join(details["requirements"]["raw_text"].split())
    weights = {}
    if "subject score with weighting" in text:
        require(text.count("subject score with weighting") == 1 and
                re.search(r"Physical Education \(PE\).{1,15}subject score with weighting [x×] 2\.0\b", text), code)
        weights["Physical Education"] = 2
    if institution and weights != institution:
        raise ValueError(f"Conflicting THEi and JUPAS subject weights for {code}")
    return weights
