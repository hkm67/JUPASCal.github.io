"""Lingnan University 2027 entry weights and programme-specific ApL lists."""
import re

import pdfplumber

from admission_cycle import REFERENCE, ROOT, read
from hkbu_apl_2026 import approved_names
from lingu_2027_sources import (ARCHIVE, CALCULATOR, CONTROLS, LEGACY, MULTIPLE,
                               MULTIPLE_GRADES, REJECTION, SUPPLEMENTAL)


REQUIREMENTS = ("https://www.ln.edu.hk/admissions/ug/f/upload/629/3362/"
                "Admission%20Requirements_JUPAS%20%28UG%20Website%29%2026-27.pdf")
EDB = ("https://www.edb.gov.hk/attachment/en/curriculum-development/cross-kla-studies/"
       "applied-learning/course-information/2025-2027/Full%20Course%20List%202025-27%20Cohort_2024%201216.pdf")
AREAS = "https://comm.hkbu.edu.hk/content/dam/comm-assets/document/admissions/comm-apl-2026-entry.pdf"
RENAME_668 = "https://applications.edb.gov.hk/circular/upload/EDBCM/EDBCM25127E.pdf#page=16"
COURSE_740 = ("https://www.edb.gov.hk/attachment/en/curriculum-development/cross-kla-studies/"
              "applied-learning/course-information/2026-2028/26_KOL%20Marketing%20and%20GenAI%2826-28%29_e.pdf")
REG = read(ROOT / "data/raw/subjects.canonical.json")


def _areas():
    # The archived HKBU table lists the learning areas of 101 current and
    # discontinued subjects, including old subjects absent from EDB's new list.
    courses = read(ROOT / "Reference(2026)/HKBU/hkbu_apl.json")["JS2370"]["apl"]
    names = [approved_names([course])[0] for course in courses]
    starts = {
        "Creative Studies": "Taking a Chance on Dance",
        "Media and Communication": "Film and Video Studies",
        "Business, Management and Law": "Marketing in Global Trade",
        "Services": "Fundamental Cosmetology",
        "Applied Science": "Sports Coaching and Management",
        "Engineering and Production": "Automotive Technology",
    }
    breaks = [names.index(first) for first in starts.values()] + [len(names)]
    if breaks != [0, 17, 39, 57, 70, 85, 101]:
        raise ValueError("Review the historical ApL learning areas")
    areas = {area: set(names[i:j]) for area, i, j in zip(starts, breaks, breaks[1:])}
    current = {}
    with pdfplumber.open(REFERENCE / "EDB/ApL_courses_2025_27.pdf") as pdf:
        for page in pdf.pages[:3]:
            for cell, _, code, desc, *_ in page.extract_tables()[0][1:]:
                if cell and "Applied Learning Chinese" in cell:
                    break
                if cell:
                    area = " ".join(re.search("[A-Za-z].*", cell, re.S)[0].split())
                label = " ".join(desc.replace("–", "-").split())
                name = max((s for s in REG["category_b"] if s in label), key=len)
                if any(name in areas[key] for key in areas if key != area):
                    raise ValueError(f"{code}: contradictory ApL learning areas")
                areas[area].add(name)
                current[code] = name
    available = {s for s in REG["category_b"] if REG["category_b_available_from"].get(s, 0) <= 2027}
    if len(current) != 52 or set.union(*areas.values()) != available:
        raise ValueError("Refresh the ApL learning areas")
    return areas


def _table(page):
    # Several tables have no top border. Without this explicit edge the
    # first subject or a cross-page continuation disappears.
    top = min(line["top"] for line in page.edges if line["orientation"] == "v" and line["height"] > 16)
    return page.extract_table({"explicit_horizontal_lines": [top]})


def _subject_names(label):
    name = " ".join(label.split())
    if name == "Technology and Living":
        return [s for s in REG["category_a"] if s.startswith("Technology and Living (")]
    if match := re.match(r"Mathematics Extended Part Module ([12]) ", name):
        return [REG["math_extended"][f"module_{match[1]}"]]
    if name not in REG["category_a"] + REG["core"]:
        raise ValueError(f"Unknown Lingnan subject {name}")
    return [name]


def _academic(pdf):
    records = {}
    for page in pdf.pages[5:12]:
        for code, _, cell, weight in _table(page):
            if cell == "HKDSE Subjects":
                continue
            if code:
                if code in records or not re.fullmatch(r"JS7\d{3}", code):
                    raise ValueError(f"Review Lingnan code {code}")
                records[code] = record = {"weights": {}, "apl": "none", "areas": set(), "names": set()}
            for subject in _subject_names(cell):
                if subject in record["weights"]:
                    raise ValueError(f"Duplicate Lingnan subject {subject}")
                record["weights"][subject] = float(weight)
    return records


def _recognition(pdf, records, areas):
    for page in pdf.pages[12:17]:
        table = _table(page)
        if page.page_number == 13:
            table = [(row[0], row[3], *row[4:7]) for row in table[2:]]
        for code, _, category, courses, multiplier in table:
            if code:
                record = records[code]
            area = " ".join(category.split())
            if area.startswith("Applied Learning Chinese"):
                continue  # Chinese alternative, never an ordinary elective
            if courses == "All Courses":
                names = areas[area]
                record["areas"].add(area)
            else:
                names = set()
                for raw in re.split(r"\s*/\s*", " ".join(courses.split())):
                    name = raw.replace("CHI- ENG", "CHI-ENG")
                    if name == "Interior and Event Spatial Design":
                        name = "Interior and Exhibition Design"
                    if REG["category_b_available_from"].get(name, 0) > 2027:
                        continue
                    if name not in areas[area]:
                        raise ValueError(f"Review Lingnan ApL {name} in {area}")
                    names.add(name)
            record["names"].update(names)
            if float(multiplier) != 1:
                record["weights"].update(dict.fromkeys(sorted(names), float(multiplier)))
    for record in records.values():
        if record["names"]:
            record["apl"] = "any" if record["areas"] == areas.keys() else sorted(record["names"])
    if sum(p["apl"] != "none" for p in records.values()) != 17:
        raise ValueError("Review Lingnan ApL programme coverage")


def _historical_apl(previous):
    approved = read(previous / "lingu_apl.json")
    evidence = read(ARCHIVE)
    samples = evidence["samples"]
    if evidence["calculator_year"] != 2026 or samples.keys() != {
        *CONTROLS, *SUPPLEMENTAL, *(f"D{n}" for n in LEGACY.values())
    }:
        raise ValueError("Review the archived Lingnan ApL calculator cases")
    aliases = {"D688": "Pâtisserie and Café Operations", "D726": "Practical Translation (CHI-ENG)"}
    for key, case in samples.items():
        subject = aliases.get(key, case["name"])
        if subject not in REG["category_b"]:
            raise ValueError(f"Unrecognised Lingnan ApL course {subject}")
        if key in CONTROLS:
            actual = {code for code in approved if code != "_meta" and subject in approved[code]}
            if actual != case["scores"].keys() or case["scores"].get("JS7214") != 34:
                raise ValueError(f"{key}: review the Lingnan 2026 calculator")
        else:
            for code in case["scores"]:
                approved[code].append(subject)
    return approved


def _check_electives(codes):
    archive = read(MULTIPLE)
    if archive["calculator_year"] != 2026 or archive["empty_scores_message"] != REJECTION:
        raise ValueError("Review the Lingnan calculator's elective limits")
    # With Math 3 and Physics 3 the second Distinction II pushes Physics
    # out of the best five. Without an academic or language elective the
    # calculator explicitly rejects both attempted pairs of ApL courses.
    expected = [32, 32, 35, 26, 24, 24, 36, None, None, 29, 25, 29]
    for extra, case, total in zip(MULTIPLE_GRADES, archive["cases"], expected, strict=True):
        if case["grades"] != {"D010": "4", "D020": "4", "D030": "3", **extra}:
            raise ValueError("Review Lingnan's elective profile")
        results = case["scores"]
        if results.get("JS7214") != total or (total is None and results):
            raise ValueError("Review Lingnan's ApL and language limits")
        if "DC90" in extra and results.keys() != codes:
            raise ValueError("Review Lingnan programmes with two or more languages")


def programmes_2027():
    areas = _areas()
    with pdfplumber.open(REFERENCE / "LingU/Admission_requirements.pdf") as pdf:
        records = _academic(pdf)
        _recognition(pdf, records, areas)
    _check_electives(records.keys())
    previous = ROOT / "Reference(2026)/LingU"
    academic = {row["code"]: row["subject_weights"] for row in read(previous / "LingU_2026_Data.json")}
    previous_apl = _historical_apl(previous)
    languages = read(previous / "lingu_catc_weights.json")
    for code, p in records.items():
        p["previous_apl"] = sorted(set(previous_apl[code])) if code in previous_apl else "none"
        p["previous_weights"] = {
            subject: weight for label, weight in academic[code].items()
            for part in label.split(" / ") for subject in _subject_names(part)
        }
        if languages[code] != 1:
            p["previous_weights"].update(dict.fromkeys(REG["category_c"], languages[code]))
            p["weights"].update(dict.fromkeys(REG["category_c"], languages[code]))
    return records


def rules(code, p, core, review, baseline):
    if core != {"chi": "3", "eng": "3", "math": "3" if code == "JS7225" else "2", "csd": "A"}:
        raise ValueError(f"{code}: review Lingnan core requirements")
    old = baseline[code]
    if review["basis"] != "historical" or old["formula_2026_id"] != "best5":
        raise ValueError(f"{code}: check Lingnan admission formula and historic score basis")
    if old["subject_weights_2026"] != p["previous_weights"]:
        raise ValueError(f"{code}: archived Lingnan weights disagree with the previous calculator")
    if isinstance(old["apl_policy"], list) and not set(old["apl_policy"]) <= set(p["previous_apl"]):
        raise ValueError(f"{code}: archived Lingnan recognition list changed")
    flags = [
        "Lingnan's 2026 calculator accepts two language electives despite an error message stating a "
        "one-language limit. Confirm with Lingnan if relying on two languages for entry."
    ]
    evidence = [REQUIREMENTS, CALCULATOR]
    if p["apl"] != "none":
        evidence.extend([EDB, AREAS])
        flags.append("Lingnan lists accepted 2027 Applied Learning courses and weights. The estimate uses "
                     "the 2026 calculator's grade conversion and counts one course for entry and up to two for scoring.")
    if code == "JS7123":
        flags.append("The 2027 estimate retains the 2026 calculator’s 1.25 weighting for Category C "
                     "pending confirmation in the new calculator.")
    if code == "JS7905":
        evidence.append(RENAME_668)
        flags.append("The 2027 table names Interior and Event Spatial Design. "
                     "EDB code 668 is called Interior and Exhibition Design for the 2027 exam.")
    if code == "JS7606":
        evidence.append(COURSE_740)
        flags.append("Lingnan lists KOL Marketing and Generative AI. EDB lists it for the 2028 exam, "
                     "so it is excluded from 2027 results.")
    result = {
        "min_requirements_2027": {
            **core, "elect1": {"count": 1, "subjects": ["Any"], "grade": "2"},
            "elect2": {"count": 1, "subjects": ["Any"], "grade": "2"},
        },
        "subject_weights_2026": p["previous_weights"], "subject_weights_2027": p["weights"],
        "apl_policy": p["previous_apl"], "apl_min_level": "l3", "apl_max": 2, "apl_eligibility_max": 1,
        "category_c_max": 4, "category_c_eligibility_max": 2,
        "evidence": evidence, "review_flags": flags,
    }
    if result["apl_policy"] != p["apl"]:
        result["entry_apl_policy"] = p["apl"]
    return result
