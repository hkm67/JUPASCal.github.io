"""Read EdUHK's parallel 2026 and 2027 weight columns and annual ApL lists."""
import re

import pdfplumber

from admission_cycle import REFERENCE, ROOT, read
from eduhk_2027_sources import PAGE as CALCULATOR


REQUIREMENTS = "https://www.eduhk.hk/acadprog/downloads/EdUHK_Entrance%20Requirements%20and%20Admission%20Score%20Calculation.pdf"
APL = "https://www.eduhk.hk/acadprog/downloads/EdUHK_ApL%20Recognition%20and%20Subject%20Weightings.pdf"
GENERAL = "https://www.apply.eduhk.hk/ug/jupas/"
REG = read(ROOT / "data/raw/subjects.canonical.json")
M12 = REG["math_extended"]["combined"]
NAMES = {**REG["aliases"], "Math": REG["core"][2], "English": "English Language", "M1/M2": M12}


def _subjects(value):
    name = NAMES.get(value, value)
    if name in REG["expansions"]:
        return REG["expansions"][name]
    if name in REG["core"] + REG["category_a"]:
        return [name]
    raise ValueError(f"Unknown EdUHK subject {value}")


def _apl(path):
    with pdfplumber.open(path) as pdf:
        text = "\n".join(p.extract_text() for p in pdf.pages)
    lists = {}
    code = None
    for line in text.replace("Interior and\nEvent Spatial Design^", "Interior and Event Spatial Design^").splitlines():
        match = re.match(r"^(JS8\d{3}) ", line)
        if match:
            code = match[1]
            lists[code] = []
        if "▪" not in line or not code:
            continue
        for item in line.split("▪")[1:]:
            for subject in re.split(r"\s*/\s*", item.strip()):
                if subject == "Interior and Event Spatial Design^":
                    continue  # EdUHK footnote specifies 2028 examination onwards.
                name = REG["aliases"].get(subject, subject)
                if name not in REG["category_b"]:
                    raise ValueError(f"{code}: unknown EdUHK ApL {subject!r}")
                if name not in lists[code]:
                    lists[code].append(name)
    if len(lists) != 13 or not all(lists.values()):
        raise ValueError(f"Incomplete EdUHK ApL list from {path}")
    return lists


def _weights(cell, apl_subjects):
    value = " ".join(cell.split())
    if value in {"N/A", "(No subject weighting)"}:
        return {}, []
    value = re.sub(r"BAFS \(Accounting\s*/\s*Business Management\)", "BAFS", value)
    value = re.sub(r"Specified ApL [Ss]ubject(?:\(s\)|s)", "ApL", value)
    shared = value.startswith("The best one subject of ")
    value = value.removeprefix("The best one subject of ").replace(" or ApL", ", ApL")
    chunks = re.split(r"\(x(\d+(?:\.\d+)?)\*?\)", value)
    if len(chunks) < 3 or chunks[-1]:
        raise ValueError(f"Review EdUHK weight cell {cell!r}")
    weighted = {}
    for group, multiplier in zip(chunks[::2], chunks[1::2]):
        for item in group.strip().split(", "):
            names = apl_subjects if item == "ApL" else _subjects(item)
            if not names:
                raise ValueError(f"Missing named subjects for {cell!r}")
            for name in names:
                weighted[name] = float(multiplier)
    # JS8007 and JS8013 award a SINGLE premium across both Categories A and B.
    if shared:
        if set(weighted.values()) != {1.5}:
            raise ValueError(f"Review EdUHK shared premium {cell!r}")
        return {}, [{"subjects": list(weighted), "count": 1, "weight": 1.5}]
    return weighted, []


def _rows(path):
    rows = {}
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for row in table:
                    if re.fullmatch(r"JS8\d{3}", row[0] or ""):
                        if row[0] in rows:
                            raise ValueError(f"Duplicate EdUHK row {row[0]} in {path}")
                        rows[row[0]] = row
    return rows


def _minimum(code, row):
    chi, eng, math, csd, first, second = row[2:8]
    minimum = {"chi": chi, "eng": eng}
    if code == "JS8507":
        if " ".join(math.split()) != "Any 3 other subjects: Level 2":
            raise ValueError("Check the three-subject requirement for EdUHK JS8507")
        # Mathematics and CSD may each count as one of the three. Both are
        # core subjects in our model and are never matched as electives.
        any_subject = {"grade": "2", "subjects": ["Any"]}
        return {
            **minimum, "math": "2", "csd": "A", "elect1": {**any_subject, "count": 1},
            "alternatives": [
                {**minimum, "math": "2", "elect1": {**any_subject, "count": 2}},
                {**minimum, "csd": "A", "elect1": {**any_subject, "count": 2}},
                {**minimum, "elect1": {**any_subject, "count": 3}},
            ],
            "conditional_remarks": "Chinese and English plus three other subjects. "
                "Mathematics and CSD may each count towards the three. CSD carries no score.",
        }
    level, _, names = " ".join(first.split()).partition(" in ")
    subjects = [s for item in names.split(" / ") for s in _subjects(item)] if names else ["Any"]
    return {
        **minimum, "math": math, "csd": csd,
        "elect1": {"count": 1, "subjects": subjects, "grade": level},
        "elect2": {"count": 1, "subjects": ["Any"], "grade": second},
    }


def programmes_2027():
    # The 2026 score booklet supplies side-by-side subject weights. Check
    # the 2027 column against EdUHK's separate requirements table.
    scores = _rows(REFERENCE / "JUPAS/EdUHK_2026.pdf")
    entry = _rows(REFERENCE / "EdUHK/Entrance_requirements_and_scoring.pdf")
    if scores.keys() != entry.keys() or len(entry) != 26:
        raise ValueError("Review EdUHK programme coverage in the two publications")
    old_apl = _apl(ROOT / "Reference(2026)/EdUHK/EdUHK_ApL_Recognition_and_Subject_Weightings.pdf")
    new_apl = _apl(REFERENCE / "EdUHK/ApL_recognition.pdf")
    records = {}
    for code, row in entry.items():
        old = _weights(scores[code][2], old_apl.get(code))
        current = _weights(scores[code][-2], new_apl.get(code))
        if _weights(row[8], new_apl.get(code)) != current:
            raise ValueError(f"{code}: EdUHK entry and historical publication disagree on 2027 weights")
        if (code in new_apl) != ("Specified ApL" in row[8]):
            raise ValueError(f"{code}: EdUHK recognition list and entry table disagree")
        records[code] = {"old": old, "current": current, "minimum": _minimum(code, row)}
    return records


def rules(code, entry, core, review):
    requirements = entry["minimum"]
    if {key: requirements[key] for key in core} != core:
        raise ValueError(f"{code}: inconsistent EdUHK and JUPAS core requirements")
    revised = review["basis"] == "recalculated"
    if revised != (code in {"JS8012", "JS8702"}):
        raise ValueError(f"{code}: review EdUHK recalculated score basis")
    current, current_pools = entry["current"]
    historical, historical_pools = entry["old"]
    record = {
        "min_requirements_2027": requirements, "apl_policy": "any",
        "apl_max": 2 if code == "JS8507" else 1,
        "subject_weights_2026": current if revised else historical, "subject_weights_2027": current,
        "best_of_weights_2026": current_pools if revised else historical_pools,
        "best_of_weights_2027": current_pools,
        "evidence": [GENERAL, REQUIREMENTS, APL, CALCULATOR],
    }
    if revised:
        record.update(subject_weights_2026_official=historical,
                      best_of_weights_2026_official=historical_pools)
    if code == "JS8507":
        record["review_flags"] = [
            "With four scored subjects and Attained CSD, EdUHK's calculator shows one extra point. "
            "This estimate follows EdUHK's published rule that CSD earns no points."
        ]
    return record
