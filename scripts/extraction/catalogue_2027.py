"""Assemble a review catalogue. Only rows with an explicit scorer are calculable."""
from admission_cycle import BENCHMARK, ENTRY, REFERENCE, STAGE, read, write


def assemble(roster, details, review, city, scale, cuhk, calculators):
    rows = review["programmes"]
    if roster.keys() != rows.keys() or roster.keys() != details.keys() or not rows:
        raise ValueError("Catalogue must cover exactly the reviewed roster")
    city_by_code = {item["jupas_code"]: item for item in city}
    if len(city_by_code) != len(city) or scale["benchmark_year"] != BENCHMARK:
        raise ValueError("Conflicting CityUHK records or incorrect conversion year")
    for data, schools in [(city_by_code, {"CityUHK"}), (cuhk, {"CUHK"}), (calculators, {"HKU", "PolyU"})]:
        if data.keys() != {k for k, item in roster.items() if item["institution"] in schools}:
            raise ValueError(f"Catalogue rule coverage mismatch for {sorted(schools)}")
    programmes = []
    for code, item in sorted(roster.items()):
        detail, info = details[code], rows[code]
        if (code != item["jupas_code"] or info["eligibility_year"] != ENTRY
                or info["institution"] != item["institution"] or info["url"] != item["url"]
                or detail["jupas_code"] != code or detail["institution"] != item["institution"]):
            raise ValueError(f"{code}: mismatched source or entry year")
        score = info["comparison"]
        if (info["benchmark_year"] != (BENCHMARK if score else None)
                or bool(score) != (info["basis"] != "no history")
                or ("new" in info["jupas_changes"] and score)):
            raise ValueError(f"{code}: inconsistent historical benchmark")
        # Keep the original language of elective alternatives. Flattening the
        # JUPAS rows would make an OR look like a list of mandatory subjects.
        requirements = detail["requirements"]
        row = {
            **item, "changes": info["jupas_changes"], "review": info["review"],
            "intake": info["quota_text"], "shared_group": info["shared_with_group"],
            "core": requirements["programme_core"], "requirements": requirements["raw_text"],
            "statistics": detail["statistics"], "benchmark": score, "basis": info["basis"],
            "scoring_basis_year": info["scoring_basis_year"], "score_publication": info["score_publication"],
            "original": info["published"] if info["revision"] else None,
            "formula": None, "scorer": None,
        }
        if code in city_by_code:
            rules = city_by_code[code]
            if (rules["scores_2026"] != score or rules["scoring_basis_year"] != ENTRY
                    or info["scoring_basis_year"] != ENTRY or (score and info["basis"] != "recalculated")):
                raise ValueError(f"{code}: CityUHK benchmark and rule years must match")
            row.update(scorer="cityu", formula=rules["formula_2027"], city=rules)
        elif code in cuhk:
            book = cuhk[code]["handbook"]
            row.update(formula=book["formula"], weights=book["weight"], notes=book.get("notes"))
        elif code in calculators:
            feed = calculators[code]
            if feed["institution"] != item["institution"]:
                raise ValueError(f"{code}: wrong calculator feed")
            row.update(formula=feed["formula"], weights=feed["weights"],
                       notes=feed.get("specific_electives"), calculator_changes=feed["changes"])
        elif info["revision"]:
            row.update(weights=info["revision"]["revised_weights"])
        programmes.append(row)
    return {"entry": ENTRY, "benchmarkYear": BENCHMARK, "fetched": review["fetched"],
            "programmes": programmes, "cityScale": scale}


def main():
    catalogue = assemble(read(STAGE / "roster.json"), read(STAGE / f"details_{ENTRY}.json"),
                         read(STAGE / "review.json"), read(REFERENCE / "CityU/CityU_2027_Data.json"),
                         read(REFERENCE / "CityU/CityU_2027_Scale.json"),
                         read(STAGE / "CUHK_2027_requirements.json"), read(STAGE / "calculators.json"))
    rows = catalogue["programmes"]
    write(STAGE / f"catalogue_{ENTRY}.json", catalogue)
    print(f"The standalone {ENTRY} catalogue lists {len(rows)} programmes and scores "
          f"{sum(bool(r['scorer']) for r in rows)} CityUHK programmes. Use npm run build:2027 for the full app.")


if __name__ == "__main__":
    main()
