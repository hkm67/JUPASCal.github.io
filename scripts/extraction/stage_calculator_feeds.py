"""Compare staged HKU and PolyU entry rules with their archived calculator feeds.

Run check_2027_feeds.py first. Keep benchmark scores separate from entry rules.
HKU's inline multipliers and footnote references stay in the formula. The
weights map contains the additional subject tables supplied by each institution.
"""
from collections import Counter
import math
import re

from bs4 import BeautifulSoup

from admission_cycle import BENCHMARK, ENTRY, ROOT, STAGE, read, write

ARCHIVE = ROOT / f"Reference({BENCHMARK})"
OUTPUT = STAGE / "calculators.json"


def clean(value):
    return " ".join((value or "").split())


def cell(node):
    return clean(node.get_text(" ")) if node else ""


def put_weight(weights, subject, value):
    weight = float(value)
    if not subject or subject in weights or not math.isfinite(weight) or weight < 0:
        raise ValueError(f"Invalid or duplicate subject weight: {subject} {value}")
    weights[subject] = weight


def hku_weights(html):
    weights = {}
    for row in BeautifulSoup(html or "", "html.parser").select("table tr"):
        multiplier = re.fullmatch(r"[xX×]\s*(\d+(?:\.\d+)?)", cell(row.th))
        if not multiplier:
            raise ValueError(f"Unknown HKU weight: {cell(row)}")
        for subject in re.split(r"\s*/\s*", cell(row.td)):
            put_weight(weights, subject, multiplier[1])
    return weights


def hku_programme(item, year):
    soup = BeautifulSoup(item["accordionHTML"], "html.parser")
    rows = soup.select(".section-Minimum-Level-Requirement tr")
    minimum = {}
    if len(rows) >= 2:
        names, levels = [[cell(td) for td in row.select("td")] for row in rows[-2:]]
        if len(names) == len(levels) == 6:
            minimum = dict(zip(names, levels))
    formula = ""
    for row in soup.select("table tr"):
        heading = cell(row.th)
        if "HKDSE Scoring Formula" not in heading:
            continue
        if not re.search(rf"\b{year}\s*[-–]\s*{year + 1}\b", heading):
            raise ValueError(f"{item['programme_code']}: unexpected HKU formula year: {heading}")
        formula = cell(row.td)
        break
    weights = hku_weights(item.get("field_hkuad_dse_subject_w"))
    review = []
    if "weighting" in formula.lower() and not weights:
        review.append("Formula references missing subject weighting table")
    return dict(institution="HKU", name=clean(item["programme_name"]), formula=formula,
                weights=weights, minimum=minimum, minimum_scope="programme",
                specific_electives=cell(soup.select_one(".section-Specific-Elective-Subject-Requirement td")),
                other_requirements=cell(soup.select_one(".section-Other-Requirements td")),
                review=review)


def hku(payload, year):
    records = {}
    for faculty in payload["data"]["programme"].values():
        for programme in faculty.values():
            number = programme.get("programme_code") or ""
            if not re.fullmatch(r"\d{4}", number):
                continue  # Non-JUPAS programmes
            code = "JS" + number
            record = hku_programme(programme, year)
            if code in records and records[code] != record:
                raise ValueError(f"{code}: conflicting HKU listings across faculties")
            records[code] = record
    return records


def polyu(payload, year):
    settings = payload.get("jupas_calculator", payload)
    if str(settings["year"]) != str(year):
        raise ValueError(f"Expected PolyU calculator for {year}")
    data = settings["data"]
    minimum = {clean(r["name"]): clean(r["level"]) for r in settings["requirements"]}
    records = {}
    for entry in data["ADMISSIONS"]:
        code = entry["JUPAS Code"]
        if not re.fullmatch(r"JS\d{4}", code) or code in records:
            raise ValueError(f"Invalid or duplicate PolyU code: {code}")
        weights = {}
        for row in data.get(code) or []:
            put_weight(weights, clean(row["Subject Name"]), row["Subject Weighting"])
        records[code] = dict(
            institution="PolyU", name=clean(entry["Scheme / Programme"]),
            formula=clean(entry.get("Admission Score Calculation Mechanism")),
            weights=weights, minimum=minimum, minimum_scope="institution",
            preferred_subjects=clean(entry.get("Preferred Subjects")),
            relevant_subjects=clean(entry.get("Relevant Subjects")),
            remarks=clean(entry.get("Remarks")),
            review=[] if weights else ["No subject weight table"],
        )
    return records


def compare(current, previous, listed):
    if not current or not previous or set(current) != listed:
        raise ValueError(f"Missing calculator data or roster mismatch: {set(current) ^ listed}")
    for code, record in current.items():
        if not record["formula"]:
            record["review"].append("Missing scoring formula")
        minimum = record["minimum"]
        if len(minimum) != 6 or not all(minimum.values()):
            record["review"].append("Incomplete minimum requirements")
        if code not in previous:
            record["changes"] = ["new"]
            continue
        old = previous[code]
        changed = [key for key in record if key not in {"institution", "review"} and old[key] != record[key]]
        # JS6822 abbreviates English in 2027 without changing its multiplier.
        if "formula" in changed and (re.sub(r"\bEnglish\b", "Eng", old["formula"])
                                     == re.sub(r"\bEnglish\b", "Eng", record["formula"])):
            changed.remove("formula")
        record["changes"] = changed
        record["previous"] = {key: old[key] for key in changed}
    return current


def main():
    roster = read(STAGE / "roster.json")
    output = {}
    for institution, parser, archive in (
        ("HKU", hku, ARCHIVE / "HKU/hku_raw_api.json"),
        ("PolyU", polyu, ARCHIVE / "PolyU/polyu_drupal_settings.json"),
    ):
        listed = {code for code, r in roster.items() if r["institution"] == institution}
        current = parser(read(STAGE / f"{institution}_feed.json"), ENTRY)
        previous = parser(read(archive), BENCHMARK)
        output.update(compare(current, previous, listed))
        changes = Counter(field for record in current.values() for field in record["changes"])
        review = [code for code, record in current.items() if record["review"]]
        print(institution, len(current), "changes", dict(changes), "review", review,
              "no longer listed", sorted(set(previous) - listed))
    write(OUTPUT, dict(sorted(output.items())))


if __name__ == "__main__":
    main()
