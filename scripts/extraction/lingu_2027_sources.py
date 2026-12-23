"""Collect synthetic Lingnan 2026 reference scores while that calculator remains public.

The single-course cases contain four fixed DSE grades and one Applied
Learning grade. The additional cases distinguish eligibility from scoring.
"""
from datetime import date
import json
import time

from admission_cycle import REFERENCE, ROOT, read, write
from lingu_apl_scrape import BASE, CORE, DELAY, _get, probe
from lingu_calc_scrape import probe as scored_result

CALCULATOR = "https://www.ln.edu.hk/admissions/ug/page/detail/114"
ARCHIVE = REFERENCE / "LingU/calculator_2026.json"
MULTIPLE = REFERENCE / "LingU/electives_2026.json"
LEGACY = read(ROOT / "data/raw/subjects.canonical.json")["category_b_legacy_codes"]
CONTROLS = ["D720", "D668", "D703", "D702"]
SUPPLEMENTAL = ["D688", "D726", "D590", "D659"]
MULTIPLE_GRADES = [
    {"DC88": "N1P", "DC90": "C2P"},
    {"D150": "3", "DC88": "N1P", "DC90": "C2P"},
    {"DC88": "N1P", "DC90": "C2P", "DC91": "C2P"},
    {"D150": "3", "D720": "D2", "D688": "D2"},
    {"D150": "3", "D720": "DI"},
    {"D150": "3", "D720": "TT"},
    {"DC88": "N1P", "DC90": "C2P", "DC91": "C2P", "DC92": "C2P"},
    {"D720": "D2", "D688": "D2"},
    {"D720": "DI", "D688": "TT"},
    {"D720": "D2", "DC88": "N1P"},
    {"D150": "3", "D720": "D2"},
    {"D150": "3", "D720": "D2", "D701": "DI", "DC88": "N1P"},
]
REJECTION = ("Candidates must have at least 2 Elective Subjects. If Category B and C subjects "
             "are taken, at most 1 subject from each category will be counted.")


def archive(samples):
    if any(samples[key]["scores"].get("JS7214") != 34 for key in CONTROLS):
        raise ValueError("Lingnan's historical reference cases no longer match. Check the calculator year.")
    write(ARCHIVE, {
        "source": CALCULATOR, "retrieved": date.today().isoformat(),
        "calculator_year": 2026, "fixed_subjects": CORE, "apl_grade": "D2",
        "samples": dict(sorted(samples.items())),
    })


def refresh():
    names = {s["id"]: s["name"] for s in json.loads(_get(BASE + "jp_score_calculator.p_get_elec_subj"))}
    keys = [CONTROLS[0], *sorted(f"D{n}" for n in LEGACY.values()), *CONTROLS[1:], *SUPPLEMENTAL]
    samples = {}
    for key in keys:
        scores = probe({**CORE, key: "D2"})
        samples[key] = {"name": names[key], "scores": scores}
        time.sleep(DELAY)
    archive(samples)
    cases = []
    for electives in MULTIPLE_GRADES:
        grades = {"D010": "4", "D020": "4", "D030": "3", **electives}
        try:
            scores = scored_result(grades)
            if not scores:
                raise ValueError("Empty Lingnan score response")
        except RuntimeError as error:
            if str(error) != "calculator error: " + REJECTION:
                raise
            scores = {}
        cases.append({"grades": grades, "scores": scores})
        time.sleep(DELAY)
    archive_multiple(cases)


def archive_multiple(cases):
    write(MULTIPLE, {
        "source": CALCULATOR, "retrieved": date.today().isoformat(), "calculator_year": 2026,
        "empty_scores_message": REJECTION, "cases": cases,
    })


if __name__ == "__main__":
    refresh()
