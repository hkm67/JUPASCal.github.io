"""Check sixth-subject bonuses and weighting ties in a freshly generated workbook. Run from the app root."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from unittest.mock import patch

import openpyxl

import build_2026_excel
import validate
from steps import EN_TO_ZH
from layout import ENGINE_DATA_START_ROW, ELIG_DATA_START_ROW


def trim_copy(workbook, codes):
    """Keep the generated score formulas and their input references at their original addresses."""
    source = openpyxl.load_workbook(workbook, read_only=True)
    # Run only the non-retaker score path. Excluding the workbook's unrelated
    # reports and lookups keeps LibreOffice recalc fast across many profiles.
    wb = openpyxl.Workbook()
    wb.active.title = "主頁"
    engine = wb.create_sheet("計分版")
    eligibility = wb.create_sheet("入學要求")
    for number, row in enumerate(source["計分版"].iter_rows(), 1):
        if number >= ENGINE_DATA_START_ROW and row[0].value not in codes:
            continue
        for cell in row:
            if cell.value is not None:
                engine[cell.coordinate] = cell.value
    for row in source["入學要求"].iter_rows(min_row=ELIG_DATA_START_ROW, min_col=28, max_col=30):
        for cell in row:
            if cell.value is not None:
                eligibility[cell.coordinate] = cell.value
    source.close()
    wb.save(workbook)


def check_scores(work):
    # JS5101: five Level 5 subjects score 5 × 5.5, Chemistry is the unused sixth.
    expected = {"edge-6th-L2": {"JS5101": 27.5}, "edge-6th-L3": {"JS5101": 27.5 + 0.25 * 3}}
    students = json.loads(Path(__file__).with_name("test_students.json").read_text(encoding="utf-8"))
    profiles = {s["name"]: s for s in students}
    # Same grade fixtures as the production TypeScript audit.
    ties = Path(__file__).parents[1] / "score_ties.json"
    for case in json.loads(ties.read_text(encoding="utf-8")):
        grades = case["grades"]
        code = case["code"]
        name = f"{code}-{case['case']}" if "case" in case else code
        profiles[name] = {
            "cores": {"chi": grades["Chinese Language"], "eng": grades["English Language"],
                      "math": grades["Mathematics (Compulsory Part)"]},
            "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in grades.items() if s in EN_TO_ZH],
        }
        if "Mathematics Extended Part (Module 1)" in grades:
            profiles[name]["m12"] = {"module": 1, "grade": grades["Mathematics Extended Part (Module 1)"]}
        expected[name] = {c: case["expected"] for c in [code, *case.get("also", [])]}
    workbook = work / "calculator.xlsx"
    profile = work / "office"
    output = work / "out"
    output.mkdir()

    # Reuse the generator and fixtures while leaving the normal build and user profile alone.
    with patch.object(build_2026_excel, "OUTPUT_XLSX", workbook):
        build_2026_excel.main()
    trim_copy(workbook, {code for checks in expected.values() for code in checks})
    with patch.object(validate, "GEN", workbook), patch.object(validate, "PROFILE", profile):
        validate.seed_profile()
        inputs = [work / f"{name}.xlsx" for name in expected]
        for path in inputs:
            validate.write_input(profiles[path.stem], path)

    subprocess.run(["soffice", "--headless", f"-env:UserInstallation={profile.as_uri()}",
                    "--convert-to", "xlsx", "--outdir", output, *inputs], check=True, timeout=300)
    for name, checks in expected.items():
        wb = openpyxl.load_workbook(output / f"{name}.xlsx", read_only=True, data_only=True)
        try:
            rows = wb["計分版"].iter_rows(max_col=10, values_only=True)
            scores = {r[0]: r[9] for r in rows if r[0]}
            for programme, expected_score in checks.items():
                score = scores[programme]
                if not isinstance(score, (int, float)) or abs(score - expected_score) > 1e-6:
                    raise AssertionError(f"{programme} {name}: expected {expected_score}, got {score}")
                print(f"{programme} {name}: {score:.2f}")
        finally:
            wb.close()


if __name__ == "__main__":
    with TemporaryDirectory() as temp:
        check_scores(Path(temp))
