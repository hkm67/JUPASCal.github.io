"""Stage the public 2027 interview tables for review without visiting archived URLs at build time.

The 2026 collectors assumed every July interview was after results and silently
skipped merged cells. Keep the actual schedule windows for this cycle. The
separate selection_2027 module combines them with reviewed programme notices.
"""
import argparse
import hashlib
from pathlib import Path
import re

import requests
from bs4 import BeautifulSoup

from admission_cycle import ENTRY, REFERENCE, STAGE, read, write

TABLES = {
    "HKU": ("https://admissions.hku.hk/apply/jupas/interview", "pertains to the 2027 JUPAS admissions"),
    "EdUHK": ("https://www.apply.eduhk.hk/ug/jupas_interview", "JUPAS candidates for the 2027 Entry"),
    "HKBU": ("https://admissions.hkbu.edu.hk/admissions/hkdse.html", "preliminary interview arrangement for the 2027 entry"),
}
POLYU = "https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-interview-arrangement"
MISSING = {"-", "–", "—", "N/A"}


def text(node):
    return " ".join(node.get_text(" ", strip=True).split())


def page_for(html, marker):
    soup = BeautifulSoup(html, "html.parser")
    if marker not in text(soup):
        raise ValueError(f"Could not confirm the interview cycle using {marker!r}")
    return soup


def put(out, code, fields):
    if not re.fullmatch(r"JS[A-Z0-9]{4}", code) or code in out:
        raise ValueError(f"Invalid or duplicate interview code {code!r}")
    if any(re.search(r"\b20(?!27)\d\d\b", str(v)) for v in fields.values()):
        raise ValueError(f"Unexpected year in interview schedule for {code}")
    out[code] = fields


def parse_windows(school, html):
    """Read before/after columns, preserving rows with no regular session."""
    soup = page_for(html, TABLES[school][1])
    out = {}
    for table in soup.select("table"):
        rows = table.select("tr")
        if not rows or not re.search(r"before (?:release of )?HKDSE results", text(rows[0]), re.I):
            continue
        for row in rows[1:]:
            cells = row.find_all(["td", "th"])
            if not cells:
                continue
            code = text(cells[0]).split()[0]
            if school == "HKU":
                code = "JS" + code
            if len(cells) == 2 and cells[-1].get("colspan") == "2":
                # One window spanning both columns. This is not two rounds.
                put(out, code, {"date": text(cells[-1])})
                continue
            if len(cells) != (3 if school == "HKU" else 4):
                raise ValueError(f"Check the interview table structure for {code}")
            data = {}
            for side, cell in zip(("before", "after"), cells[-2:]):
                options = cell.select("li")
                value = " / ".join(text(n) for n in options) if options else text(cell)
                if value in MISSING:
                    continue
                if value.lower() == "stay tuned":
                    data["pending"] = True
                elif "encouraged" in value.lower() and "before the release" in value.lower():
                    # HKU uses the second column for a first-round priority note.
                    data["priority_before"] = True
                else:
                    if not re.search(r"Jan|Feb|Mar|Apr|May|June|July|August", value, re.I):
                        raise ValueError(f"Unrecognised interview cell for {code}: {value}")
                    data[side] = value.removesuffix(" *")
            put(out, code, data)
    if not out:
        raise ValueError(f"No {school} interview schedule found")
    return out


def parse_polyu(fetch):
    out = {}
    for page in range(12):
        url = POLYU + (f"?page={page}" if page else "")
        soup = page_for(fetch("polyu" + (str(page) if page else ""), url), "programmes in 2027/28")
        rows = soup.select(".views-row")
        if not rows:
            raise ValueError(f"Empty PolyU interview page {page}")
        for row in rows:
            code = text(row.select_one(".views-field-title"))
            data = {}
            for field, label in (("date", "Date of Interview"), ("mode", "Mode")):
                nodes = row.select(f".field--field-prog-interview-{field}")
                if nodes:
                    data[field] = " / ".join(text(n).removeprefix(label).strip() for n in nodes)
            if data:
                if set(data) != {"date", "mode"}:
                    raise ValueError(f"Check PolyU interview details for {code}")
                data["page"] = page
            put(out, code, data)
        more = [a["href"] for a in soup.select(".pager a[href]")]
        if not more:
            return out
        if f"?page={page + 1}" not in more:
            raise ValueError("Check PolyU interview pagination")
    raise ValueError("PolyU interview schedule exceeded 12 pages")


def parse_hkmu(script, calculator):
    # Bind the conditions to precisely the asset used by the score collector.
    if hashlib.sha256(script.encode()).hexdigest() != calculator["sha256"]:
        raise ValueError("Refresh the HKMU calculator snapshot before reviewing interviews")
    if 'Admission Interview is not required.' not in script:
        raise ValueError("Check HKMU's default interview policy")
    pattern = r'\["Admission Interview Code"\]\s*==\s*"([^"]+)"\)\s*\{\s*admInterviewText\s*=\s*`([^`]+)`'
    types = {}
    for key, body in re.findall(pattern, script):
        lines = [line.strip("- ") for line in body.split("<br><br>")]
        if len(lines) < 3 or lines[0] != "On a selective basis" or key in types:
            raise ValueError(f"Check HKMU interview notice {key}")
        when = lines[2].removeprefix("Will be conducted ").removesuffix(" the release of HKDSE examination results")
        if when not in ("before or after", "after", "before"):
            raise ValueError(f"Check HKMU interview timing {key}")
        types[key] = {"mode": lines[1], "window": when}
    expected = {v["interview_code"] for v in calculator["programmes"].values()} - {"General"}
    if not expected or set(types) != expected:
        raise ValueError("HKMU calculator and interview conditions disagree")
    return types


def collect(fetch, roster, calculator):
    tables = {}
    for school, (url, _) in TABLES.items():
        rows = parse_windows(school, fetch(school.lower(), url))
        tables[school] = {"source": url, "programmes": rows}
    tables["PolyU"] = {"source": POLYU, "programmes": parse_polyu(fetch)}
    for school, data in tables.items():
        roster_keys = {k for k, r in roster.items() if r["institution"] == school}
        keys = set(data["programmes"])
        if school == "HKBU":
            # HKBU only lists programmes that have published an interview date.
            roster_keys -= {"JS2010", "JS2025", "JS2310", "JS2510", "JS2620", "JS2910"}
        if keys != roster_keys:
            raise ValueError(f"Review {school} interview coverage: {sorted(roster_keys ^ keys)}")
    script = fetch("hkmu-js", calculator["asset"])
    tables["HKMU"] = {
        "source": calculator["source"],
        "calculator_sha256": calculator["sha256"],
        "conditions": parse_hkmu(script, calculator),
    }
    return {"entry": ENTRY, "schedules": tables}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", type=Path, help="Use cached public HTML and HKMU calculator script")
    parser.add_argument("--archive", action="store_true", help="Replace the reviewed schedule tables")
    args = parser.parse_args()

    def fetch(name, url):
        if args.local:
            return (args.local / (name + (".txt" if name == "hkmu-js" else ".html"))).read_text(encoding="utf-8")
        response = requests.get(url, timeout=45)
        response.raise_for_status()
        return response.content.decode("utf-8").replace("\r\n", "\n")

    roster = read(REFERENCE / "JUPAS/roster.json")
    calculator = read(REFERENCE / "HKMU/calculator.json")
    data = collect(fetch, roster, calculator)
    destination = (REFERENCE if args.archive else STAGE) / "Selection/schedules.json"
    write(destination, data)
    print("Interview schedules staged in", destination)


if __name__ == "__main__":
    main()
