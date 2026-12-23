"""Reconcile the next entry year with historical results. Review only, never a runtime dataset."""
import re
from collections import Counter

import pdfplumber

from admission_cycle import BASELINE, BENCHMARK, CONFIG, ENTRY, PAGES, STAGE, read, write
from stage_2026_scores import validate, UNPUBLISHED


def revised_scores(pdf):
    """The last two columns of the EdUHK table contain revised weights and remarks."""
    revisions = {}
    for page in pdf.pages:
        for table in page.extract_tables():
            for row in table:
                if not re.fullmatch(r"JS8\d{3}", row[0] or ""):
                    continue
                note = " ".join((row[-1] or "").split())
                if "Lower Quartile" not in note and "revised" not in note.lower():
                    continue
                match = re.search(rf"\b{ENTRY} entry Lower Quartile: ([\d.]+) Median: ([\d.]+)", note)
                if not match or not row[2] or not row[-2] or row[0] in revisions:
                    raise ValueError(f"{row[0]}: check revised score and weights in EdUHK remarks")
                revisions[row[0]] = {
                    "scores": dict(zip(("lq", "median"), map(float, match.groups()))),
                    "original_weights": row[2], "revised_weights": row[-2],
                }
    validate(((k, v["scores"]) for k, v in revisions.items()), set(CONFIG["recalculatedProgrammes"]))
    return revisions


def benchmark(code, school, scores, revisions):
    published = scores.get(code)
    revision = revisions.get(code)
    source = CONFIG["recalculatedInstitutions"].get(school)
    if revision:
        if not published or school != "EdUHK":
            raise ValueError(f"{code}: revised scores without matching original")
        source = CONFIG["recalculatedProgrammes"][code]
    return {
        "benchmark_year": BENCHMARK if published else None,
        "scoring_basis_year": ENTRY if source or not published else CONFIG["defaultScoringYear"],
        "basis": "no history" if not published else "recalculated" if source else "historical",
        "basis_source": source, "published": published, "revision": revision,
        "comparison": revision["scores"] if revision else published,
    }


def verify_roster(roster, old, details, sources):
    if not roster or roster.keys() != details.keys() or sources.keys() != PAGES.keys():
        raise ValueError("Incomplete roster, details or source list")
    for group, summary in sources.items():
        before = {code for code, row in old.items() if row["institution"] == group}
        after = {code for code, row in roster.items() if row["institution"] == group}
        if (not after or sorted(after - before) != summary["added"] or sorted(before - after) != summary["removed"]
                or len(after) != summary["current"] or len(before) != summary["previous"]):
            raise ValueError(f"{group}: roster differs from the source report")
    for code, item in roster.items():
        detail = details[code]
        if (item["institution"] not in sources or code != item["jupas_code"]
                or old.get(code, item)["institution"] != item["institution"]
                or any(item[k] != detail[k] for k in ("institution", "jupas_code", "url", "name_en", "name_zh"))
                or not detail["requirements"]["programme_core"]):
            raise ValueError(f"{code}: inconsistent details or institution")
        for kind in ("Application", "Offer"):
            years = detail["statistics"].get(kind, {})
            if code in old and str(BENCHMARK) not in years:
                raise ValueError(f"{code}: missing {kind} statistics")
            for year, row in years.items():
                if int(year) > BENCHMARK or sum(row[b] for b in "ABCDE") != row["total"]:
                    raise ValueError(f"{code}: invalid {kind} history for {year}")


def changes(prior, detail):
    if not prior:
        return ["new"]
    result = [k for k in ("name_en", "name_zh", "quota") if prior[k] != detail[k]]
    for key in ("programme_core", "programme_electives", "general_core", "general_electives"):
        def normalize(data):
            return sorted((re.sub(r"\s+notes?\s*\d*$", "", " ".join(x["subject"].split()), flags=re.I),
                           x["min_level"]) for x in data.get(key, []))
        before, after = prior["jupas_requirements"], detail["requirements"]
        if normalize(before) != normalize(after):
            result.append(key)
        elif before.get(key) != after.get(key):
            result.append(key + "_labels_or_order")
    if prior["jupas_requirements"].get("notes") != detail["requirements"].get("notes"):
        result.append("notes")
    return result


def main():
    baseline = read(BASELINE)
    old = {p["jupas_code"]: p for p in baseline}
    roster = read(STAGE / "roster.json")
    details = read(STAGE / f"details_{ENTRY}.json")
    sources = read(STAGE / "sources.json")
    verify_roster(roster, old, details, sources["institutions"])
    if len(old) != len(baseline):
        raise ValueError("Duplicate code in baseline")
    scores = validate(read(STAGE / f"published_scores_{BENCHMARK}.json").items(),
                      old.keys() - set().union(*UNPUBLISHED.values()))
    with pdfplumber.open(STAGE / f"EdUHK_{BENCHMARK}.pdf") as pdf:
        revisions = revised_scores(pdf)
    cuhk = read(STAGE / "CUHK_2027_requirements.json")
    calculators = read(STAGE / "calculators.json")
    for data, schools in ((cuhk, {"CUHK"}), (calculators, {"HKU", "PolyU"})):
        if data.keys() != {k for k, p in roster.items() if p["institution"] in schools}:
            raise ValueError(f"Missing or extra programme codes for {schools}")
    coverage = read(STAGE / "feed_coverage.json")
    for school in ("HKU", "CUHK", "PolyU"):
        report = coverage[school]
        missing = [code for code in report["missing"] if not (
            school == "CUHK" and code == "JS4472" and cuhk[code]["formula"] and not cuhk[code]["feed_present"])]
        if missing or report["extra"] or report.get("missing_weight_tables"):
            raise ValueError(f"{school}: unresolved coverage gap in feed_coverage.json")
    records = {}
    for code, item in sorted(roster.items()):
        school, detail = item["institution"], details[code]
        evidence = cuhk.get(code) or calculators.get(code) or {}
        raw = detail["quota_raw_text"]
        shared = sorted(set(re.findall(r"JS[A-Z0-9]{4}", raw))) if "combined" in raw.lower() else []
        if shared and (code not in shared or not set(shared) <= roster.keys()):
            raise ValueError(f"{code}: check joint intake {raw}")
        records[code] = {
            "institution": school, "url": item["url"], "eligibility_year": CONFIG["eligibilityYear"],
            "score_publication": sources["institutions"][school]["publication"],
            **benchmark(code, school, scores, revisions),
            "quota_text": raw, "shared_with_group": shared,
            "jupas_changes": changes(old.get(code), detail),
            "calculator_changes": evidence.get("changes", []), "review": evidence.get("review", []),
        }
    for code, row in records.items():
        group = row["shared_with_group"]
        if any(records[other]["shared_with_group"] != group for other in group):
            raise ValueError(f"{code}: inconsistent joint intake group")
    removed = sorted(old.keys() - roster.keys())
    report = {"fetched": sources["fetched"], "removed": removed, "programmes": records}
    write(STAGE / "review.json", report)
    lines = [f"# {ENTRY} entry source review", "", f"JUPAS listings retrieved {sources['fetched']}.",
             "Change counts compare published fields. Wording changes can affect these counts.",
             "The counts below use direct JUPAS code matches. Institution checks can supply "
             "additional benchmarks when a programme changes code. See unified_report.json after building the full dataset.", "",
             "| Group | Listed | New | Removed | With scores | Recalculated | Core changes | Elective changes |",
             "|---|---:|---:|---:|---:|---:|---:|---:|"]
    for school, src in sources["institutions"].items():
        rows = [r for r in records.values() if r["institution"] == school]
        counts = Counter(k for r in rows for k in r["jupas_changes"])
        lines.append(f"| [{school}]({src['publication']}) | {len(rows)} | {counts['new']} | {len(src['removed'])} "
                     f"| {sum(bool(r['comparison']) for r in rows)} | {sum(r['basis']=='recalculated' for r in rows)} "
                     f"| {counts['programme_core']} | {counts['programme_electives']} |")
    lines.extend(["", "The historical files retain removed codes " + ", ".join(removed) + ".",
                  "", "## Programmes without a direct score match", "",
                  ", ".join(k for k, r in records.items() if not r["comparison"]), "",
                  "## Source differences and calculator changes", ""])
    for code, row in records.items():
        notes = row["review"] + row["calculator_changes"]
        notes += [field for field in row["jupas_changes"] if field in ("programme_core", "programme_electives")]
        if row["revision"]:
            notes.append(f"revised LQ and median {row['comparison']['lq']} and {row['comparison']['median']}")
        if notes:
            labels = ", ".join(note.replace("_", " ") for note in notes)
            lines.append(f"- [{code}]({row['url']}) {labels}")
    lines.extend(["", "## Returning programmes with a different listed name", "",
                  "Check programme continuity before using a historical score.", ""])
    for code, row in records.items():
        if {"name_en", "name_zh"}.intersection(row["jupas_changes"]):
            field = "name_en" if "name_en" in row["jupas_changes"] else "name_zh"
            lines.append(f"- [{code}]({row['url']}) {old[code][field]} → {roster[code][field]}")
    (STAGE / "REVIEW.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    matches = Counter(r["basis"] for r in records.values())
    print(f"JUPAS code matching found {len(records)} programmes and {len(removed)} removals. "
          f"{matches['historical']} original scores, {matches['recalculated']} recalculated, "
          f"{matches['no history']} without a direct match before institution checks.")


if __name__ == "__main__":
    main()
