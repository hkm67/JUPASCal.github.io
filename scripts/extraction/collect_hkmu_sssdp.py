"""Refresh the public HKMU calculator tables and THEi/UOWCHK programme facts.

Only extract data from the public pages. No downloaded JavaScript is executed.
The default destination is staging. Review the diff before replacing an archive.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from admission_cycle import ROOT, REFERENCE, STAGE, read, write

HKMU = "https://admissions.hkmu.edu.hk/ug/jupas/"
SUBJECTS = read(ROOT / "data/raw/subjects.canonical.json")
TABLES = ("staticScoreTable", "staticProgrammeSubjectWeights", "jupasProgramRemark")


def table(script, name):
    parts = re.split(r"\bvar\s+" + name + r"\s*=\s*", script)
    if len(parts) != 2:
        raise ValueError(f"Expected one table for {name}")
    # The weight table has a trailing comma in a JS object literal.
    return json.JSONDecoder().raw_decode(re.sub(r",\s*}", "}", parts[1], count=20))[0]


def parse_calculator(script, source, details):
    conversion, weights, remarks = (table(script, name) for name in TABLES)
    codes = {k for k in details if k.startswith(("JS9", "JSSU"))}
    if len(remarks) != len(codes) or {r["JUPAS Code"] for r in remarks} != codes:
        raise ValueError("HKMU calculator and current JUPAS roster differ")
    # The generic Core table omits Attained. Check the separately stated
    # treatment of CSD and LS as well as the calculator's selection step.
    if not all(re.search(pattern, script) for pattern in (
        r"or above in CSD will be counted as 'Level 2'",
        r"CSD_WT_SCORE\s*>=\s*LS_WT_SCORE",
        r"count_catB\s*>=\s*2",
    )):
        raise ValueError("Review HKMU CSD, Liberal Studies and Applied Learning rules")
    block = re.search(r"var\s+jupasPastScoreData\s*=\s*\{(.*?)\}\s*;?\s*function", script, re.S)
    if not block or not all(re.search(pattern, script) for pattern in [
        r"median\s*=\s*scoreList\[i\]\[1\]", r"lowerQuartile\s*=\s*scoreList\[i\]\[2\]",
    ]):
        raise ValueError("Check the order/year of the HKMU historical score columns")
    scores = {}
    for code, rows in re.findall(r"(JS\w{4})\s*:\s*(\[\[.*?\]\])", block[1], re.S):
        if code not in codes:
            continue
        for term, median, lower in json.loads(rows.replace("'", '"')):
            if term == "2604":
                if code in scores or not 0 < float(lower) <= float(median):
                    raise ValueError(f"Unexpected 2026 HKMU score for {code}")
                scores[code] = {"median": float(median), "lq": float(lower)}
    if set(scores) != codes - {"JS9210", "JS9019"}:
        raise ValueError("HKMU 2026 coverage changed. Recheck against JUPAS.")
    out = {}
    for row in remarks:
        code = row["JUPAS Code"]
        if (row["Best 5?"], row["M1/M2"], row["Category A only?"]) != ("Y", "Y", "N"):
            raise ValueError(f"Recheck HKMU formula {code}")
        if bool(row["Elective Subject Weighting"]) != bool(weights.get(code)):
            raise ValueError(f"Missing HKMU weights for {code}")
        out[code] = {
            "best": 5, "allow_m1_m2": True, "weights": weights.get(code, {}),
            "scores_2026": scores.get(code), "url": row["Program URL"],
            "interview_code": row["Admission Interview Code"],
        }
    return {"source": HKMU, "asset": source, "sha256": hashlib.sha256(script.encode()).hexdigest(),
            "entry": 2027, "conversion": conversion, "programmes": dict(sorted(out.items()))}


def normalized(name):
    return " ".join(name.lower().replace("–", "-").replace("—", "-").split())


def thei_courses(names):
    titles = {normalized(s): s for s in SUBJECTS["category_b"]}
    titles.update({normalized(k): v for k, v in SUBJECTS["aliases"].items() if v in SUBJECTS["category_b"]})
    titles["the essential of theatre arts"] = "The Essentials of Theatre Arts"
    ordered = sorted(titles, key=len, reverse=True)
    seen = set()
    # The site uses both one-title-per-line lists and inline enumerations.
    # Read a whole course name before consuming separators, since "and"
    # can also be part of a title.
    for line in names:
        rest = normalized(line).rstrip(".")
        # JSSV02 also lists two ApL Chinese courses for NCS candidates.
        # Alternative Chinese qualifications are outside the ordinary DSE
        # elective model. Do not award the standard ApL equivalent grades.
        if rest in {"chinese for the service industry", "practical chinese in hospitality"}:
            continue
        while rest:
            key = next((k for k in ordered if rest == k or rest.startswith((k + ",", k + " /", k + " and "))), None)
            if key is None:
                raise ValueError(f"Check THEi Applied Learning subjects: {rest}")
            seen.add(titles[key])
            rest = re.sub(r"^(?:,\s*(?:and )?| / | and )", "", rest[len(key):])
    return [s for s in SUBJECTS["category_b"] if s in seen]


def parse_thei(text):
    # Restrict matching to the listed ApL names, never the rest of the page.
    lines = text.splitlines()
    relevant = "Relevant ApL subjects include:"
    if relevant in text:
        names = text.split(relevant, 1)[1].split("\n")
        if not names[0].strip():
            end = next((i for i, line in enumerate(names) if line.startswith(("2. ", "For Year "))), None)
            if end is None:
                raise ValueError("Check the end of the THEi ApL list")
            names = names[1:end]
        else:
            names = names[:1]
        subjects = thei_courses(names)
        if not subjects:
            raise ValueError("No recognised subjects in a THEi list")
    elif any("maximum of" in line and "ApL" in line and "except those" in line for line in lines):
        subjects = "any"
    else:
        raise ValueError("No THEi recognition statement")
    weights = {}
    for line in lines:
        if "subject score with weighting" in line:
            if "Physical Education (PE)" not in line or "x 2.0" not in line:
                raise ValueError(f"Review THEi subject weight {line}")
            weights["Physical Education"] = 2
    return {"apl_policy": subjects, "weights": weights}


def parse_uow(text, code):
    match = re.search(r"Average DSE score\s+Year\s+" + code + r"\s+[^\n]+\s+([0-9.]+)\s+2026\b", text)
    if not match:
        raise ValueError(f"Check the UOWCHK score label for {code}")
    return {"scores_2026": {"mean": float(match[1])}}


def parse_hsu(page, text, code):
    """The accessible list contains numeric weights. The desktop matrix uses icons."""
    text = " ".join(text.replace("#", " ").split())
    if "Best Five Subject" not in text:
        raise ValueError(f"Review best-five rule for {code}")
    required = []
    if "with English and Mathematics" in text:
        required = SUBJECTS["core"][1:3]
    elif "with Mathematics (Compulsory Part) inclusive" in text:
        required = [SUBJECTS["core"][2]]
    weights, default = {}, 1
    if "Subject Weighting" in text:
        table = next((t for t in page.select("table") if "Subject Weight:" in t.get_text()), None)
        if table is None:
            raise ValueError(f"Missing HSUHK subject table for {code}")
        for tr in table.select("tr"):
            cells = list(tr.stripped_strings)
            if not cells or not cells[-1].startswith("Subject Weight:"):
                continue
            label, weight = cells[0], int(cells[-1].split(":")[-1])
            if label.startswith("Others"):
                default = weight
                continue
            if label.startswith("Mathematics Extended"):
                names = [SUBJECTS["math_extended"][f"module_{i}"] for i in (1, 2)]
            elif label == "Science: Combined Science":
                names = [s for s in SUBJECTS["category_a"] if s.startswith("Combined Science")]
            else:
                names = [label.removeprefix("Science: ")]
            for name in names:
                if name not in SUBJECTS["core"] + SUBJECTS["category_a"] + list(SUBJECTS["math_extended"].values()):
                    raise ValueError(f"Unknown HSUHK subject {name}")
                if weight:
                    weights[name] = weight
        if len(weights) < 10:
            raise ValueError(f"Missing subject weights for {code}")
    allow_bc = "ONE Category B or Category C" in text
    if not allow_bc and "Category A electives and M1/M2" not in text:
        raise ValueError(f"Check categories for {code}")
    return {"weights": weights, "required": required, "default_weight": default,
            "allow_bc": allow_bc, "mentions_previous_cycle": "2026-27 admission score calculation" in text}


def collect(details, fetch, script_url=None):
    page = BeautifulSoup(fetch("hkmu", HKMU), "html.parser")
    if "2027/28" not in page.get_text(" "):
        raise ValueError("Check HKMU entry year")
    scripts = [urljoin(HKMU, n.get("data-src") or n.get("src", "")) for n in page.select("script[data-src], script[src]")]
    for url in reversed([script_url] if script_url else scripts):
        if not url.startswith(HKMU.split("/ug/")[0] + "/"):
            continue
        code = fetch("hkmu-js", url)
        if "staticProgrammeSubjectWeights" in code and "jupasProgramRemark" in code:
            hkmu = parse_calculator(code, url, details)
            break
    else:
        raise ValueError("HKMU calculator asset missing")
    out = {}
    for code, row in details.items():
        if not code.startswith(("JSSV", "JSSW", "JSSH")):
            continue
        url = row["programme_websites"][-1 if code.startswith("JSSH") else 0].replace("http://", "https://")
        page = BeautifulSoup(fetch(code, url), "html.parser")
        content = "\n".join(page.stripped_strings)
        if code.startswith("JSSH"):
            data = parse_hsu(page, content, code)
        else:
            data = parse_thei(content) if code.startswith("JSSV") else parse_uow(content, code)
        out[code] = {"source": url, **data}
    return hkmu, out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", type=Path, help="Read cached public pages for a reproducible parse")
    parser.add_argument("--archive", action="store_true", help="Write verified tables to Reference(2027)")
    args = parser.parse_args()

    def fetch(name, url):
        if args.local:
            return (args.local / (name + (".txt" if name == "hkmu-js" else ".html"))).read_text(encoding="utf-8")
        r = requests.get(url, timeout=45)
        r.raise_for_status()
        return r.content.decode("utf-8")

    details = read(REFERENCE / "JUPAS/details_2027.json")
    hkmu, other = collect(details, fetch)
    dest = REFERENCE if args.archive else STAGE
    write(dest / "HKMU/calculator.json", hkmu)
    write(dest / "SSSDP/programme_facts.json", other)
    print(f"Extracted {len(hkmu['programmes'])} HKMU and {len(other)} THEi/UOWCHK/HSUHK programmes")


if __name__ == "__main__":
    main()
