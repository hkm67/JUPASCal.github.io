"""Refresh the HKBU cohort means and a small set of public calculator examples.

Run separately when refreshing the archive. The offline build reads the
reviewed JSON and never sends student records to an external calculator.
"""
import argparse
from datetime import date
import json
import time
from urllib.parse import urljoin

from bs4 import BeautifulSoup
import requests

from admission_cycle import REFERENCE, read, write

PAGE = "https://admissions.hkbu.edu.hk/admissions/hkdse.html"
ARCHIVE = REFERENCE / "HKBU/score_references.json"
APL_ARCHIVE = REFERENCE / "HKBU/apl_calculator.json"
PAIR_ARCHIVE = REFERENCE / "HKBU/elective_pairs.json"
APL_CORE = ["A010:4", "A020:4", "A030:4", "A045:0", "A130:4"]
PAIR_CORE = ["A010:4", "A020:4", "A030:2", "A045:0", "A130:4"]
PAIR_PROGRAMMES = {
    "JS2030", "JS2050", "JS2110", "JS2120", "JS2340", "JS2370", "JS2510",
    "JS2660", "JS2810", "JS2910", "JS2920", "JS2930", "JS2940", "JS2950", "JS2960",
}
LANGUAGES = "C0100J:7 C0300F:7"
MUSIC = {"JS2030", "JS2050"}
ELECTIVES = {
    "JS2340": ["A220", "A230"], "JS2370": ["A230", "A180"],
    "JS2660": ["A190", "A140"], "JS2940": ["A190", "A031"],
    "JS2960": ["A211", "A140"],
}


def references(container):
    field = container[":json"]
    if not field.startswith("setJson({scoresData: ") or not field.endswith("})"):
        raise ValueError("Review the HKBU admissions scores feed format")
    rows = json.loads(field[field.index("["):-2])
    scores = {}
    for row in rows:
        if row["year"] != "2026":
            continue
        code = row["code"]
        item = {"mean": float(row["mean"])}
        if code in MUSIC:
            remark = BeautifulSoup(row["remark"], "html.parser").get_text(" ")
            if "Music / Creative Industries" not in remark or "reference only" not in remark:
                raise ValueError(f"{code}: review the predecessor reference")
            item["predecessor"] = "JS2060"
        if code in scores:
            raise ValueError(f"Duplicate HKBU mean for {code}")
        scores[code] = item
    return scores


def sample(session, endpoint, code, electives):
    # Use exactly two electives so the best five must include the tested
    # weighting. Subject identifiers match HKBU's public programme picker.
    subjects = ["A010:4", "A020:4", "A030:4", "A045:0", *(s + ":4" for s in electives)]
    response = session.get(endpoint, params={"code": code, "subjects": subjects}, timeout=30)
    response.raise_for_status()
    row = response.json()
    if row["pgm_code"] != code or not row["subjects"]:
        raise ValueError(f"{code}: unexpected HKBU response {row.get('message')}")
    return {
        "code": code, "subjects": subjects,
        "weighted": {s["subj_code"]: s["weighted_score"] for s in row["subjects"]},
        "total": row["sum_score"],
    }


def refresh():
    roster = read(REFERENCE / "JUPAS/roster.json")
    with requests.Session() as session:
        page = session.get(PAGE, timeout=30)
        page.raise_for_status()
        container = BeautifulSoup(page.content, "html.parser").select_one(".u-style-admissions-container")
        scores = references(container)
        endpoint = urljoin(PAGE, container["data-calculationendpoint"])
        cases = [(code, ELECTIVES.get(code, ["A130", "A140"]))
                 for code, p in roster.items() if p["institution"] == "HKBU" and code in scores]
        cases.extend(("JS2960", pair) for pair in [
            ["A032", "A210"], ["A050", "A060"], ["A070", "A090"], ["A100", "A110"], ["A180", "A200"],
        ])
        checks = []
        for code, electives in cases:
            checks.append(sample(session, endpoint, code, electives))
            time.sleep(0.35)
    write(ARCHIVE, {"source": PAGE, "retrieved": date.today().isoformat(),
                    "means_2026": scores, "calculator_2027": checks})
    print(f"Archived {len(scores)} 2026 HKBU means and {len(checks)} synthetic score checks")


def refresh_apl():
    """Sample the public calculator's second elective, holding all other grades fixed."""
    with requests.Session() as session:
        page = session.get(PAGE, timeout=30)
        page.raise_for_status()
        container = BeautifulSoup(page.content, "html.parser").select_one(".u-style-admissions-container")
        url = urljoin(PAGE, container["data-programmeendpoint"])
        response = session.get(url, params={"code": "JS2310"}, timeout=30)
        response.raise_for_status()
        options = {sub["subj_code"]: sub["subj_desc"] for sub in response.json()["subjects"]
                   if sub["subj_cat"] == "B"}
        if len(options) != 104:
            raise ValueError("Review HKBU's public ApL subject list")
        endpoint = urljoin(PAGE, container["data-calculationendpoint"])
        examples = ["B720", "B702", "B736"]
        # All 26 courses named by the Academy of Film plus one exclusion.
        film = [609, 617, 639, 643, 646, 649, 650, 651, 661, 667, 668, 669,
                670, 676, 677, 678, 679, 692, 697, 705, 707, 708, 711, 719]
        sport = [590, 592, 618, 627, 660, 674, 713, 714, 720, 722]
        cases = {"JS2310": sorted(options), "JS2370": examples + ["B610", "B737", "B738"],
                 "JS2025": examples, "JS2330": sorted(examples + [f"B{n}" for n in film]),
                 "JS2620": [f"B{n}" for n in sport]}
        totals = {}
        for code, subjects in cases.items():
            totals[code] = {}
            for subject in subjects:
                params = {"code": code, "subjects": [*APL_CORE, subject + ":4"]}
                result = session.get(endpoint, params=params, timeout=30)
                result.raise_for_status()
                row = result.json()
                if row["message"] == "Not fulfill admission requirements" and row["sum_score"] is None:
                    totals[code][subject] = None
                else:
                    if row["pgm_code"] != code or not row["subjects"]:
                        raise ValueError(f"{code} {subject}: review HKBU calculator response")
                    weighted, = [item["weighted_score"] for item in row["subjects"] if item["subj_code"] == subject]
                    totals[code][subject] = {"weighted": weighted, "total": row["sum_score"]}
                time.sleep(0.45)
            print(f"Read {len(subjects)} Applied Learning cases for {code}", flush=True)
    write(APL_ARCHIVE, {
        "source": PAGE, "retrieved": date.today().isoformat(), "fixed": APL_CORE, "apl_points": 4,
        "courses": dict(sorted(options.items())), "results": totals,
    })


def controls():
    codes = {k for k, p in read(REFERENCE / "JUPAS/roster.json").items() if p["institution"] == "HKBU"}
    # JS2010 is absent from the public calculator. Chemistry is required for
    # JS2420 and is an allowed first elective for JS2410.
    checks = {code: [LANGUAGES] for code in sorted(codes - {"JS2010"})}
    for code in codes - {"JS2010", "JS2410", "JS2420", "JS2620"}:
        checks[code].append(LANGUAGES + " C0400S:7")
    checks["JS2110"] += ["B720:4 B590:4 C0100J:7", "B720:2 B590:2 C0100J:7"]
    checks["JS2310"] += ["B708:4 B720:4", "B720:4 B737:4"]
    checks["JS2620"] += ["B590:4 B627:4", "B714:4 A140:3", "B627:4 B713:4"]
    checks["JS2330"] += ["B702:4 B708:4"]
    return checks


def archive_pairs(data, checks):
    write(PAIR_ARCHIVE, {
        "source": PAGE, "retrieved": date.today().isoformat(), "fixed": PAIR_CORE,
        "fixed_override": {"JS2410": "A140:4", "JS2420": "A140:4"},
        "apl_points": 4, "pair_columns": ["first_weighted", "second_weighted", "total"],
        "pairs": dict(sorted(data.items())), "controls": checks,
    })


def refresh_pairs():
    """Measure every advertised ApL in the 15 general-acceptance programmes.

    Use two distinct electives at a time and lower Mathematics to level 2
    so the score must expose both contributions. Each case uses seven HKDSE
    subjects including CSD. Additional controls exercise the language cap.
    """
    courses = sorted(read(APL_ARCHIVE)["courses"])
    pairs = list(zip(courses[::2], courses[1::2], strict=True))
    with requests.Session() as session:
        page = session.get(PAGE, timeout=30)
        page.raise_for_status()
        container = BeautifulSoup(page.content, "html.parser").select_one(".u-style-admissions-container")
        endpoint = urljoin(PAGE, container["data-calculationendpoint"])

        def calculate(code, extras):
            first = "A140:4" if code in {"JS2410", "JS2420"} else PAIR_CORE[-1]
            args = [*PAIR_CORE[:-1], first, *extras]
            response = session.get(endpoint, params={"code": code, "subjects": args}, timeout=30)
            response.raise_for_status()
            time.sleep(0.4)
            row = response.json()
            if row["message"] == "Not fulfill admission requirements" and row["sum_score"] is None:
                return None
            if row["pgm_code"] != code or not row["subjects"]:
                raise ValueError(f"{code}: check the HKBU response for {extras}")
            return row

        data = {}
        for code in sorted(PAIR_PROGRAMMES):
            data[code] = {}
            for first, second in pairs:
                row = calculate(code, [first + ":4", second + ":4"])
                if row is None:
                    raise ValueError(f"{code}: check the recognition of {first} and {second}")
                applied = {p["subj_code"]: p["weighted_score"] for p in row["subjects"]}
                data[code][first + "+" + second] = [applied[first], applied[second], row["sum_score"]]
            print(f"Checked {len(courses)} Applied Learning courses for {code}", flush=True)
        checks = {}
        for code, cases in controls().items():
            checks[code] = {}
            for key in cases:
                row = calculate(code, key.split())
                checks[code][key] = row["sum_score"] if row else None
        archive_pairs(data, checks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    task = parser.add_mutually_exclusive_group()
    task.add_argument("--apl", action="store_true", help="Refresh the programme-specific ApL checks")
    task.add_argument("--pairs", action="store_true", help="Refresh the paired elective scores")
    args = parser.parse_args()
    if args.apl:
        refresh_apl()
    elif args.pairs:
        refresh_pairs()
    else:
        refresh()
