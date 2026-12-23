"""Check the 2026 Python diagnostic against HKUST's archived calculator."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys

from calculation_engine import calculate_programme_score


ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extended", action="store_true", help="Check all 381 profiles instead of 61")
    extended = parser.parse_args().extended
    source = [sys.executable, str(ROOT / "scripts/extraction/hkust_oracle.py"), "--legacy"]
    oracle = json.loads(subprocess.check_output(source + (["--extended"] if extended else [])))
    data = json.loads((ROOT / "data/processed/JUPAS_2026_Unified_Data.json").read_text(encoding="utf-8"))
    rows = {p["jupas_code"]: p for p in data if p["institution"] == "HKUST"}
    assert len(rows) == 33 and rows.keys() == oracle["expected"].keys()
    assert len(oracle["profiles"]) == (381 if extended else 61)

    # The published JS5901 formula doubles the sciences. The old calculator
    # omitted that multiplier, so verify its exact result on a separate copy.
    archived = deepcopy(rows["JS5901"])
    pool = next(s for s in archived["hkust_formula_steps"] if s["type"] == "best_from_pool")
    science = next(g for g in pool["weights"] if "Biology" in g["subjects"])
    assert sorted(science["subjects"]) == ["Biology", "Chemistry", "Physics"] and science["weight"] == 2
    science["weight"] = 1
    checks = differences = 0
    for code, programme in rows.items():
        for i, grades in enumerate(oracle["profiles"]):
            expected = oracle["expected"][code][i]
            for year in ("2025", "2026"):
                result = calculate_programme_score(grades, programme, year)
                score = result["final_score"]
                assert score == round(sum(s["weighted_points"] for s in result["selected"]), 2)
                if code == "JS5901":
                    assert score >= expected and (i or (score, expected) == (32, 28))
                    differences += score != expected
                    score = calculate_programme_score(grades, archived, year)["final_score"]
                assert score == expected, (code, year, i, score, expected)
                checks += 1
    # A 1.125 bonus reaches the published 43.13 median after rounding.
    grades = {"Chinese Language": "4", "English Language": "5", "Mathematics (Compulsory Part)": "5**",
              "Citizenship and Social Development": "A", "History": "3", "Music": "2",
              "Physics": "5**", "Tourism and Hospitality Studies": "5**"}
    result = calculate_programme_score(grades, rows["JS5118"])
    assert result["final_score"] == 43.13
    assert [(s["subject"], s["weighted_points"]) for s in result["selected"] if s["is_bonus"]] == [("History", 1.13)]
    print(f"HKUST Python diagnostic passed {checks} checks including {differences} JS5901 weight differences.")


if __name__ == "__main__":
    main()
