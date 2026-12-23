"""Extract published 2026 numbers for review, without making formula-basis decisions."""
import json
import math
import re

import pdfplumber

import cuhk_pdf_extract
import eduhk_pdf_extract
import hkbu_score_extract
import hkmu_pdf_extract
import lingu_score_extract
import sssdp_pdf_extract
from admission_cycle import BASELINE, BENCHMARK, CONFIG, ENTRY, STAGE, write


def tables(pdf):
    for page in pdf.pages:
        yield from page.extract_tables()


def cityu(pdf):
    for table in tables(pdf):
        code = None
        for row in table:
            if re.fullmatch(r"JS1\d{3}", row[0] or ""):
                code = row[0]
            if code and len(row) >= 20 and re.fullmatch(r"\d+(?:\.\d+)?", row[-3] or ""):
                yield code, {"median": float(row[-3]), "lq": float(row[-1])}
                code = None


def cuhk(pdf):
    for rows, faculty in cuhk_pdf_extract.group_programmes(pdf):
        if [r[2] for r in rows] != ["UQ", "M", "LQ"]:
            raise ValueError("CUHK: incomplete percentile group")
        record = cuhk_pdf_extract.parse_group(rows, faculty)
        yield record["jupas_code"], {k: float(record["score_" + k]) for k in ("uq", "median", "lq")}


def hkbu(pdf):
    for table in tables(pdf):
        record = hkbu_score_extract.parse_table(table)
        if record:
            yield record["code"], {"mean": record["score_mean"]}


def hku(pdf):
    for table in tables(pdf):
        for row in table:
            if len(row) == 6 and re.fullmatch(r"6\d{3}", row[0] or ""):
                if row[3] == "Insufficient Reference Data":
                    continue
                yield "JS" + row[0], dict(zip(("uq", "median", "lq"), map(float, row[3:])))


def hkust(pdf):
    for table in tables(pdf):
        for i, row in enumerate(table):
            if re.fullmatch(r"JS5\d{3}", row[0] or ""):
                # On page 3, the name and code occupy separate lines and
                # some scores sit on the name line immediately above the code.
                above = table[i - 1] if i and not table[i - 1][0] else [None] * 6
                yield row[0], {"median": float(row[3] or above[3]), "lq": float(row[4] or above[4])}


def polyu(pdf):
    for table in tables(pdf):
        for i, row in enumerate(table):
            if "Median" not in row:
                continue
            cells = [v for v in row if v]
            lower = next((r for r in table[i + 1:] if "Lower Quartile" in r or "Median" in r), None)
            if not lower or "Median" in lower:
                raise ValueError(f"{cells[1]}: missing PolyU lower quartile")
            yield cells[1], {"mean": float(cells[2]), "median": float(cells[-1]),
                             "lq": float([v for v in lower if v][-1])}


READERS = {
    "CityUHK": cityu, "CUHK": cuhk, "HKBU": hkbu, "HKU": hku, "HKUST": hkust,
    "PolyU": polyu, "EdUHK": eduhk_pdf_extract.published_scores_2026,
    "LingnanU": lingu_score_extract.published_scores_2026,
    "HKMU": hkmu_pdf_extract.published_scores_2026, "SSSDP": sssdp_pdf_extract.published_scores_2026,
}

# Absent from CUHK's published table, or explicitly unavailable in the HKU/PolyU PDFs.
UNPUBLISHED = {k: set(v) for k, v in CONFIG["unpublished"].items()}


def validate(rows, expected):
    scores = {}
    for code, values in rows:
        if not values or any(not isinstance(v, (float, int)) or not math.isfinite(v) or v <= 0
                             for v in values.values()):
            raise ValueError(f"{code}: invalid score {values}")
        ordered = [values[k] for k in ("lq", "median", "uq") if k in values]
        if ordered != sorted(ordered):
            raise ValueError(f"{code}: reversed percentiles {values}")
        # CUHK lists some joint programmes under multiple faculties.
        if code in scores and scores[code] != values:
            raise ValueError(f"{code}: conflicting published scores")
        scores[code] = values
    if scores.keys() != expected:
        raise ValueError(f"missing {sorted(expected - scores.keys())}, unexpected {sorted(scores.keys() - expected)}")
    return scores


def main():
    baseline = json.loads(BASELINE.read_text(encoding="utf-8"))
    results = {}
    for institution, reader in READERS.items():
        # Compare to the score year's roster. Newly introduced 2027 programmes
        # must not inherit a benchmark from a different programme.
        expected = {p["jupas_code"] for p in baseline if p["institution"] == institution}
        with pdfplumber.open(STAGE / f"{institution}_{BENCHMARK}.pdf") as pdf:
            scores = validate(reader(pdf), expected - UNPUBLISHED.get(institution, set()))
        print(f"{institution}: {len(scores)}/{len(expected)}")
        results.update(scores)
    roster = json.loads((STAGE / "roster.json").read_text(encoding="utf-8"))
    print(f"{ENTRY} roster: {len(roster.keys() & results.keys())}/{len(roster)} exact code matches")
    print("No direct match:", ", ".join(sorted(roster.keys() - results.keys())))
    output = STAGE / f"published_scores_{BENCHMARK}.json"
    write(output, dict(sorted(results.items())))
    print(f"Staged {len(results)} score records for review in {output}")


if __name__ == "__main__":
    main()
