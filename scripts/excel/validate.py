#!/usr/bin/env python
"""
Validation harness: recalc the generated Excel for each test student and diff
計分版!J and 入學要求!Z against the scores and eligibility from oracle.mjs.

Uses LibreOffice `--convert-to` with a force-recalc-on-load profile (clean, no
lingering UNO server). Grades 1–5 are written as NUMBERS (5*/5**/U as text) to
match the workbook's grade scale. See BUILD_PLAN.md "Validation".

  node scripts/excel/oracle.mjs
  ~/miniconda3/envs/jupascal/bin/python scripts/excel/build_2026_excel.py
  ~/miniconda3/envs/jupascal/bin/python scripts/excel/validate.py   # needs soffice
"""
import argparse
import collections
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from unittest.mock import patch
import warnings
import openpyxl

from layout import ENGINE_DATA_START_ROW, ELIG_DATA_START_ROW, RSC_DATA_START_ROW


def trim_copy(workbook, codes, *, include_eligibility=False, include_details=False):
    """Keep the generated score formulas and their input references at their original addresses."""
    source = openpyxl.load_workbook(workbook, read_only=True)
    # Run only the non-retaker score path. Excluding the workbook's unrelated
    # reports and lookups keeps LibreOffice recalc fast across many profiles.
    wb = openpyxl.Workbook()
    wb.active.title = "主頁"
    engine = wb.create_sheet("計分版")
    eligibility = wb.create_sheet("入學要求")
    selected_rows = set()
    for number, row in enumerate(source["計分版"].iter_rows(), 1):
        if number >= ENGINE_DATA_START_ROW and row[0].value not in codes:
            continue
        if number >= ENGINE_DATA_START_ROW:
            selected_rows.add(number - ENGINE_DATA_START_ROW + ELIG_DATA_START_ROW)
        for cell in row:
            if cell.value is not None:
                engine[cell.coordinate] = cell.value
    # Score checks need only the gates. Eligibility checks also need the
    # subject names, levels and the selected programmes' actual verdicts.
    if include_eligibility:
        selected_rows.update((2, 3))
    start = 2 if include_eligibility else ELIG_DATA_START_ROW
    rows = source["入學要求"].iter_rows(min_row=start, min_col=12 if include_eligibility else 28, max_col=30)
    for number, row in enumerate(rows, start):
        if number not in selected_rows:
            continue
        for cell in row:
            if cell.value is not None:
                eligibility[cell.coordinate] = cell.value
    if include_details:
        # Keep the programme code lookup and the actual contribution cells,
        # without the rest of the report and all its historical lookups.
        reference = wb.create_sheet("Reference Score Calculation")
        rows = source[reference.title].iter_rows(min_row=RSC_DATA_START_ROW, min_col=2, max_col=2)
        for (cell,) in rows:
            if cell.value in codes:
                reference[cell.coordinate] = cell.value
        detail = wb.create_sheet("All in One")
        for row in source[detail.title].iter_rows(min_row=49, max_row=54, min_col=6, max_col=15):
            for cell in row:
                if cell.value is not None:
                    detail[cell.coordinate] = cell.value
    source.close()
    wb.save(workbook)
    wb.close()


warnings.simplefilter("ignore")
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GEN = os.path.join(ROOT, "build", "2026 JUPAS Cal (generated).xlsx")
TOL = 0.001
ELECT_PH = ["請選擇第一選修科", "請選擇第二選修科", "請選擇第三選修科", "請選擇第四選修科"]


def grade_cell(g):
    """1–5 are numbers in the workbook's scale; 5*/5**/U stay text."""
    return int(g) if g in ("1", "2", "3", "4", "5") else g


def seed_profile(profile):
    d = profile / "user"
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "registrymodifications.xcu"), "w") as f:
        f.write(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<oor:items xmlns:oor="http://openoffice.org/2001/registry" '
            'xmlns:xs="http://www.w3.org/2001/XMLSchema" '
            'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">\n'
            ' <item oor:path="/org.openoffice.Office.Calc/Formula/Load">'
            '<prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item>\n'
            ' <item oor:path="/org.openoffice.Office.Calc/Formula/Load">'
            '<prop oor:name="ODFRecalcMode" oor:op="fuse"><value>0</value></prop></item>\n'
            '</oor:items>\n')


def write_input(student, path, workbook):
    wb = openpyxl.load_workbook(workbook)
    h = wb["主頁"]
    h["D5"] = "否"
    c = student["cores"]
    h["C8"], h["C9"], h["C10"] = grade_cell(c["chi"]), grade_cell(c["eng"]), grade_cell(c["math"])
    h["C11"] = student.get("csd", "達標")
    h["D12"] = "M2" if (student.get("m12") or {}).get("module") == 2 else "M1"
    h["C12"] = grade_cell(student["m12"]["grade"]) if student.get("m12") else "請選擇等級"
    for i in range(4):
        h[f"B{15 + i}"], h[f"C{15 + i}"] = ELECT_PH[i], "請選擇等級"
    for i, e in enumerate(student["electives"]):
        h[f"B{15 + i}"], h[f"C{15 + i}"] = e["zh"], grade_cell(e["grade"])
    if lang := student.get("lang"):
        h["B19"] = lang["zh"]
        h["C19"] = wb["計分版"][f'AB{lang["row"]}'].value
    if code := student.get("detail_code"):
        wb["All in One"]["C8"] = code
    wb.save(path)
    wb.close()


def recalc(inputs, work, jobs=1):
    # Give each worker its own profile. A running desktop instance must never
    # receive these files or have its settings or process state changed.
    out = work / "out"
    out.mkdir()
    jobs = min(jobs, len(inputs))

    def worker(index):
        profile = work / f"office-{index}"
        seed_profile(profile)
        env = dict(os.environ, HOME=str(profile), SAL_USE_VCLPLUGIN="svp", MAX_CONCURRENCY="2")
        files = inputs[index::jobs]
        for start in range(0, len(files), 4):
            batch = files[start:start+4]
            # LibreOffice converts the files in a batch sequentially. Give
            # each workbook the same time allowance as a single-file run.
            subprocess.run(
                ["soffice", "--headless", f"-env:UserInstallation={profile.as_uri()}",
                 "--convert-to", "xlsx", "--outdir", out, *batch],
                env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, check=True, timeout=900 * len(batch))
            missing = [p.name for p in batch if not (out / p.name).is_file()]
            if missing:
                raise ValueError(f"No recalculated workbook for {missing}")
            print(f"Recalculated {len(list(out.glob('*.xlsx')))}/{len(inputs)} workbooks", flush=True)

    with ThreadPoolExecutor(max_workers=jobs) as pool:
        list(pool.map(worker, range(jobs)))
    return out


def validate(work, workbook, args):
    root = Path(ROOT)
    students = json.loads((root / "scripts/excel/test_students.json").read_text())
    oracle = json.loads((root / "build/oracle_scores.json").read_text())
    entries = json.loads((root / "build/oracle_eligibility.json").read_text())
    entry = entries["entry"]
    languages = entries["additional"]
    if len(languages) != 29 or len({(s["lang"]["zh"], s["lang"]["row"]) for s in languages}) != 29:
        raise ValueError("Expected all 29 distinct language choices from the 2026 template")
    students.extend(languages)
    programmes = json.loads((root / "data/processed/JUPAS_2026_Unified_Data.json").read_text(encoding="utf-8"))
    insts = {p["jupas_code"]: p["institution"] for p in programmes}
    if (not students or len(insts) != 422 or len(students) != len(oracle)
            or {s["name"] for s in students} != oracle.keys() or entry.keys() != oracle.keys()
            or any(results.keys() != insts.keys() for results in [*oracle.values(), *entry.values()])):
        raise ValueError("Check 2026 profile and programme coverage")
    count = len(insts)
    if args.engine_only:
        if args.languages:
            students = languages
        if args.institution:
            insts = {code: school for code, school in insts.items() if school in args.institution}
        if args.student:
            students = [s for s in students if s["name"] in args.student]
        if not insts or not students:
            raise ValueError("Empty diagnostic subset")
        if args.institution and set(args.institution) != set(insts.values()):
            raise ValueError("Unknown institution")
        if args.student and set(args.student) != {s["name"] for s in students}:
            raise ValueError("Unknown student")
        trim_copy(workbook, insts, include_eligibility=True)
        oracle = {name: {c: values[c] for c in insts} for name, values in oracle.items()}
        print(f"Diagnostic score and eligibility rows: {len(students)} profiles × {len(insts)} programmes", flush=True)
    inputs = []
    for student in students:
        path = work / f"in_{student['name']}.xlsx"
        write_input(student, path, workbook)
        inputs.append(path)
    out = recalc(inputs, work, args.jobs)
    grand = 0
    report_path = work / "diagnostic.txt" if args.engine_only else root / "build/val_report.txt"
    with report_path.open("w", encoding="utf-8") as report:
        def log(msg):
            print(msg)
            print(msg, file=report)
        for student, path in zip(students, inputs):
            name = student["name"]
            wb = openpyxl.load_workbook(out / path.name, read_only=True, data_only=True)
            try:
                rows = wb["計分版"].iter_rows(min_row=ENGINE_DATA_START_ROW, max_row=ENGINE_DATA_START_ROW + count - 1, max_col=10, values_only=True)
                decisions = wb["入學要求"].iter_rows(min_row=ELIG_DATA_START_ROW,
                    max_row=ELIG_DATA_START_ROW + count - 1, max_col=26, values_only=True)
                codes = {}
                for row, decision in zip(rows, decisions, strict=True):
                    code = row[0]
                    if not code:
                        continue
                    if not args.engine_only and decision[0] != code:
                        raise ValueError(f"{name} entry row {decision[0]} differs from score row {code}")
                    codes[code] = (row[9], decision[25])
            finally:
                wb.close()
            if codes.keys() != insts.keys() or oracle[name].keys() != insts.keys():
                raise ValueError(f"{name} workbook and web calculator codes differ")
            mismatches = []
            for code, expected in oracle[name].items():
                score, verdict = codes[code]
                eligible = entry[name][code]
                if (type(score) not in (int, float) or not math.isclose(score, expected, abs_tol=TOL)
                        or type(verdict) not in (int, float) or verdict != eligible):
                    mismatches.append((code, (score, verdict), (expected, eligible)))
            grand += len(mismatches)
            counts = dict(collections.Counter(insts[code] for code, *_ in mismatches))
            log(f"{name}  {len(codes)-len(mismatches)}/{len(codes)} matched  {counts}")
            for code, actual, expected in mismatches:
                log(f"  {code}  workbook {actual}  web {expected}")
        log(f"{grand} mismatches across {len(students)*len(insts)} comparisons of score and entry verdict")
    if grand:
        raise SystemExit(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true", help="Generate a fresh, isolated workbook for the test")
    parser.add_argument("--jobs", type=int, default=2, help="Concurrent LibreOffice workers")
    parser.add_argument("--engine-only", action="store_true",
                        help="Diagnose a fresh temporary copy with score and entry formulas and their inputs")
    parser.add_argument("--institution", action="append", help="Filter diagnostic by institution, repeatable")
    parser.add_argument("--student", action="append", help="Filter diagnostic by profile name, repeatable")
    parser.add_argument("--languages", action="store_true", help="Run all language choices in the diagnostic")
    args = parser.parse_args()
    if args.engine_only and not args.rebuild:
        parser.error("--engine-only requires --rebuild to protect the original workbook")
    if (args.institution or args.student or args.languages) and not args.engine_only:
        parser.error("Use --engine-only for filtered diagnostics")
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    with TemporaryDirectory(prefix="jupas-2026-") as directory:
        work = Path(directory)
        workbook = Path(GEN)
        if args.rebuild:
            import build_2026_excel
            workbook = work / "calculator.xlsx"
            with patch.object(build_2026_excel, "OUTPUT_XLSX", workbook):
                build_2026_excel.main()
        validate(work, workbook, args)


if __name__ == "__main__":
    main()
