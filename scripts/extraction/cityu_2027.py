"""Stage CityUHK's 2027 requirements and reweighted 2026 results. Offline by default."""

import argparse
import json
import re
import shutil
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "Reference(2027)/CityU"
PDF = ARCHIVE / "CityUHK_2026.pdf"
DATA = ARCHIVE / "CityU_2027_Data.json"
SCALE = ARCHIVE / "CityU_2027_Scale.json"
SUBJECTS = json.loads((ROOT / "data/raw/subjects.canonical.json").read_text())
CHI, ENG, MATH, CSD = SUBJECTS["core"]
M1, M2 = (SUBJECTS["math_extended"][f"module_{n}"] for n in (1, 2))
NAMES = {name: name for name in SUBJECTS["category_a"]}
NAMES.update(English=ENG, Chinese=CHI, Mathematics=MATH, M1=M1, M2=M2)
NEW = {"JS1063", "JS1120"}
SCIENCES = ["Biology", "Chemistry", "Physics"]
# Left margins of the ten data columns in the 26 November 2026 edition (PDF points).
COLUMNS = (143, 180, 221, 266, 315, 423, 531, 608, 725, 770, 816)


def table_rows(page):
    """Read cells against their own vertical rules, including multi-programme cells."""
    words = page.extract_words()
    edges = [e for e in page.edges if e["orientation"] == "v" and e["height"] > 10]

    def cells(y):
        result = []
        for left in COLUMNS[:-1]:
            # A missing divider means this column is merged with the preceding one.
            lines = [e for e in edges if left <= e["x0"] < left + 4 and e["top"] <= y <= e["bottom"]]
            result.append(max(lines, key=lambda e: e["height"]) if lines else None)
        values = []
        for i, edge in enumerate(result):
            if edge is None:
                if i not in (5, 9):
                    raise ValueError(f"Missing column {i} on page {page.page_number}")
                values.append("")
                continue
            end = i + 1
            if end < len(result) and result[end] is None:
                end += 1
            values.append(" ".join(w["text"] for w in words
                                   if COLUMNS[i] <= w["x0"] < COLUMNS[end]
                                   and edge["top"] <= w["top"] + 2 <= edge["bottom"]))
        return values

    for word in words:
        if not re.fullmatch(r"JS1\d{3}", word["text"]):
            continue
        y = word["top"] + 2
        row = cells(y)
        border = next(e for e in edges if abs(e["x0"] - 14.4) < .1 and e["top"] <= y <= e["bottom"])
        has_or = any(w["text"] == "OR" and 143 <= w["x0"] < 531
                     and border["top"] <= w["top"] <= border["bottom"] for w in words)
        alternative = cells(border["bottom"] - 5)[:6] if has_or else None
        yield word["text"], row, alternative


def weights(text):
    if text == "1":
        return {}, []
    parts = re.split(r"(1\.5|1\.25): ", re.sub(r" 1:? other elective subjects$", "", text))
    if parts[0] or len(parts) < 3:
        raise ValueError(f"Unexpected subject weights: {text}")
    fixed, pools = {}, []
    for multiplier, names in zip(parts[1::2], parts[2::2]):
        names = names.strip()
        if names.endswith(" / the best of (M1/M2 / Mathematics)"):
            pools.append({"count": 1, "subjects": [MATH, M1, M2], "weight": float(multiplier)})
            names = names.split(" / the best of")[0]
        for label in names.split("/"):
            subject = NAMES[label.strip()]
            if subject in fixed:
                raise ValueError(f"Duplicate weight for {subject}")
            fixed[subject] = float(multiplier)
    return fixed, pools


def constraints(formula):
    if formula == "Best 5 subjects":
        return []
    included = re.fullmatch(r"Best 5 subjects \(include (.+)\)", formula)
    if included:
        names = [NAMES[s] for s in re.split(", | and ", included[1])]
        return [{"type": "compulsory_subjects", "subjects": names}]
    core = [{"type": "compulsory_subjects", "subjects": [CHI, ENG, MATH]}]
    if formula == "3 core + 2 elective subjects":
        return core
    if formula == ("3 Core Subjects + 2 Elective Subjects "
                   "(including at least one elective subject in Biology, Chemistry, or Physics)"):
        return core + [{"type": "compulsory_subject_pool", "subjects": SCIENCES, "count": 1}]
    raise ValueError(f"Unexpected formula: {formula}")


def elective_names(text):
    if text in ("Level 3", "Level 3 in any elective subjects", "Level 3 in any two elective subjects",
                'Level 3 in any elective subjects (except "Other Language")'):
        return ["Any"]
    if text == "Level 3 in Chemistry":
        return ["Chemistry"]
    if re.match(r"Level 3 in (one elective subject|two elective subjects) from: · ", text):
        return [NAMES[s] for label in text.split(" · ")[1:] for s in label.split("/")]
    raise ValueError(f"Unexpected elective: {text}")


def requirements(cells):
    eng, chi, math, csd, first, second = cells
    if not all(re.fullmatch("Level [2-5]", v) for v in (eng, chi, math)) or csd != "Attained":
        raise ValueError(f"Unexpected core requirements: {cells}")
    first, second = [v.partition(" [may include")[0] for v in (first, second)]
    if first == "Level 3 in Biology and Chemistry" and not second:
        pools = [["Biology"], ["Chemistry"]]
    else:
        if not second and not first.startswith(("Level 3 in two ", "Level 3 in any two ")):
            raise ValueError(f"Unexpected merged elective: {first}")
        pools = [elective_names(first), elective_names(second or first)]
    req = {"eng": eng[-1], "chi": chi[-1], "math": math[-1], "csd": "A"}
    for i, names in enumerate(pools, 1):
        req[f"elect{i}"] = {"count": 1, "subjects": names, "grade": "3", "note": ""}
    return req


def elective_policy(code, cells, exclusions):
    apl = None
    text = " ".join(cells)
    if "in the ApL subject – Medical Laboratory Science]" in text:
        apl = {"max_count": 1, "subjects": ["Medical Laboratory Science"], "points": {"Distinction II": 4}}
    elif "Distinction I or II in the ApL subjects from the following course clusters" in text:
        # The live JUPAS programme pages omit the PDF's extra comma in this cluster name.
        clusters = text.replace("Media, Production", "Media Production").strip().rstrip("]").split(" · ")[1:]
        apl = {"max_count": 1, "course_clusters": clusters,
               "points": {"Distinction I": 3, "Distinction II": 4}}
    if (apl is not None) != (code in exclusions["apl"]):
        raise ValueError(f"{code}: ApL row disagrees with notes")
    return {"allow_m1_m2": code not in exclusions["math"], "max_math_extended": 1,
            "allow_category_c": code not in exclusions["languages"], "apl": apl}


def scale(path):
    """Page 2 gives the grade conversions used for the published benchmarks."""
    with pdfplumber.open(path) as pdf:
        text = pdf.pages[1].extract_text()
    fields = {}
    for label, entries in re.findall(r"^• ([^:\n]+): (.+)$", text, re.MULTILINE):
        pairs = [entry.split(" = ") for entry in entries.split(" ; ")]
        for name in label.split("/"):
            fields[name] = {grade.removeprefix("Grade "): float(points) for grade, points in pairs}
    core = fields.pop("Category A Core and Elective subjects")
    if set(fields) != {"Japanese", "Korean", "French", "German", "Spanish", "Urdu"}:
        raise ValueError("Incomplete Category C conversions")
    return {"source_page": 2, "benchmark_year": 2026, "category_a": core, "category_c": fields}


def extract(path):
    rows = {}
    with pdfplumber.open(path) as pdf:
        if len(pdf.pages) != 11 or "JUPAS Admissions (2027 Entry)" not in pdf.pages[1].extract_text():
            raise ValueError("Expected the CityUHK 2027 entry tables")
        notes = " ".join(pdf.pages[-1].extract_text().split())

        def codes(start, end):
            return set(re.findall(r"JS\d{4}", notes.split(start, 1)[1].split(end, 1)[0]))

        exclusions = {"math": codes("modules (M1/M2) (except for", ")"),
                      "languages": codes("language subjects (except for", ")"),
                      "apl": codes("as elective subjects, except for", ", a score")}
        for page in pdf.pages[1:-1]:
            for code, cells, alternative in table_rows(page):
                if code in rows:
                    raise ValueError(f"Duplicate programme: {code}")
                req = requirements(cells[:6])
                if alternative:
                    req["alternatives"] = [requirements(alternative)]
                formula, raw_weights, median, lq = cells[6:]
                fixed, pools = weights(raw_weights)
                scores = None
                if code in NEW:
                    if median != "New Programme in 2027 JUPAS" or lq:
                        raise ValueError(f"{code}: expected a new programme marker")
                else:
                    scores = {"median": float(median), "lq": float(lq)}
                    if not 0 < scores["lq"] <= scores["median"] <= 5 * 8.5 * 1.5:
                        raise ValueError(f"{code}: unexpected score range")
                rows[code] = {
                    "jupas_code": code, "institution": "CityUHK", "source_page": page.page_number,
                    "formula_2027": formula, "subject_weights_2027": fixed, "best_of_weights_2027": pools,
                    "calculation_constraints": constraints(formula), "min_requirements_2027": req,
                    "elective_policy": elective_policy(code, cells[4:6], exclusions),
                    "scores_2026": scores, "score_basis": "cityu_2027_recalculated" if scores else None,
                    "scoring_basis_year": 2027, "benchmark_year": 2026 if scores else None,
                }
    if len(rows) != 60 or not NEW.issubset(rows):
        raise ValueError(f"Unexpected programme coverage: {sorted(rows)}")
    return [rows[code] for code in sorted(rows)]


def check_requirements(code, req, detail):
    # JUPAS lists both BAFS tracks individually and M1/M2 in one combined row.
    expected_core = {"CHINESE LANGUAGE": req["chi"], "ENGLISH LANGUAGE": req["eng"],
                     "MATHEMATICS COMPULSORY PART": req["math"],
                     "CITIZENSHIP AND SOCIAL DEVELOPMENT": "Attained"}
    actual_core = {d["subject"]: d["min_level"] for d in detail["programme_core"]}
    if actual_core != expected_core:
        raise ValueError(f"{code}: JUPAS core levels differ: {actual_core} vs {expected_core}")
    expected = set()
    for pattern in [req, *req.get("alternatives", [])]:
        electives = [s for slot in ("elect1", "elect2") for s in pattern[slot]["subjects"]]
        for s in electives:
            if s == "Any":
                label = "ANY 2 SUBJECTS" if electives.count(s) == 2 else "ANY 1 SUBJECT"
                if pattern is not req:
                    label += (f" for students who have attained Level {pattern['math']} or above"
                              " in MATHEMATICS COMPULSORY PART")
                expected.add(label)
            elif s in (M1, M2):
                expected.add("MATHEMATICS EXTENDED MODULE 1 OR 2")
            elif s == "Business, Accounting and Financial Studies":
                expected.update([f"{s.upper()} (ACCOUNTING)", f"{s.upper()} (BUSINESS MANAGEMENT)"])
            else:
                expected.add(s.upper())
    actual = {d["subject"] for d in detail["programme_electives"] if d["min_level"] == "3"}
    if actual != expected or len(actual) != len(detail["programme_electives"]):
        raise ValueError(f"{code}: JUPAS elective names or levels differ: {actual ^ expected}")
    text = detail["raw_text"]
    first, second = (req[slot]["subjects"] for slot in ("elect1", "elect2"))
    two_from_pool = first == second and first != ["Any"]
    if two_from_pool != ("Two of the following elective subjects:" in text):
        raise ValueError(f"{code}: JUPAS two-elective pool differs")
    if first != second and not (len(first) == len(second) == 1 and "Any" not in second):
        if text.count("One of the following elective subjects:") != 2:
            raise ValueError(f"{code}: JUPAS separate elective pools differ")


def cross_check(rows, stage):
    roster = json.loads((stage / "roster.json").read_text())
    expected = {code for code, item in roster.items() if item["institution"] == "CityUHK"}
    actual = {r["jupas_code"] for r in rows}
    if expected != actual:
        raise ValueError(f"CityUHK roster differs: {expected ^ actual}")
    scores = json.loads((stage / "published_scores_2026.json").read_text())
    details = json.loads((stage / "details_2027.json").read_text())
    for row in rows:
        code = row["jupas_code"]
        if scores.get(code) != row["scores_2026"]:
            raise ValueError(f"{code}: benchmark mismatch")
        detail = details[code]["requirements"]
        check_requirements(code, row["min_requirements_2027"], detail)
        apl = row["elective_policy"]["apl"]
        if apl:
            text = " ".join(detail["raw_text"].split())
            if any(name not in text for name in apl.get("subjects", apl.get("course_clusters"))):
                raise ValueError(f"{code}: JUPAS ApL eligibility differs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, help="Import and verify a JUPAS staging directory")
    parser.add_argument("--check", action="store_true", help="Check archived data without writing")
    args = parser.parse_args()
    source = args.stage / PDF.name if args.stage else PDF
    rows = extract(source)
    if args.stage:
        cross_check(rows, args.stage)
    output = {path: json.dumps(value, indent=2, ensure_ascii=False) + "\n"
              for path, value in [(DATA, rows), (SCALE, scale(source))]}
    if args.check:
        if any(path.read_text() != content for path, content in output.items()) or PDF.read_bytes() != source.read_bytes():
            raise ValueError("Archived CityUHK files differ from the extraction")
    else:
        ARCHIVE.mkdir(exist_ok=True, parents=True)
        if args.stage:
            shutil.copyfile(source, PDF)
        for path, content in output.items():
            path.write_text(content)
    print(f"CityUHK 2027: {len(rows)} programmes, {sum(bool(r['scores_2026']) for r in rows)} benchmarks")


if __name__ == "__main__":
    main()
