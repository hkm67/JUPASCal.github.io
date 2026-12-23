"""Check scoring rules, programme entry routes and contributions in a trimmed 2026 build."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import openpyxl

import build_2026_excel
import validate
from layout import ENGINE_DATA_START_ROW, ELIG_DATA_START_ROW
from steps import EN_TO_ZH


def add_sssdp_cases(profiles, expected):
    """Use Level 4 cores to isolate elective choices and CSD contributions."""
    eligibility = {}

    def case(name, electives, scores, eligible, *, csd="達標", **other):
        profiles[name] = {
            "cores": {"chi": "4", "eng": "4", "math": "4"}, "csd": csd,
            "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in electives],
            **other,
        }
        expected[name] = scores
        eligibility[name] = eligible

    # THEi must count its four cores. Shue Yan and Tung Wah may replace
    # the two CSD points with a better result. Chu Hai scores 3C+1X.
    case("single-elective", [("History", "5")],
         {"JSSV02": 19, "JSST02": 19, "JSSY01": 19, "JSSC02": 17},
         {"JSSV02": 1, "JSSV05": 0, "JSST03": 0, "JSSC02": 1, "JSSU14": 0})
    case("single-no-csd", [("History", "5")], {"JSSV02": 17, "JSST02": 17},
         {"JSSV02": 0, "JSST02": 0}, csd="請選擇等級")
    # JSSV09 and JSSV13 have published 2025 comparisons. Only new JSSV14
    # displays the 2026 entry formula with Physical Education weighted ×2.
    case("thei-physical-education", [("Physical Education", "5**"), ("History", "5*")],
         {"JSSV09": 21, "JSSV13": 21, "JSSV14": 28, "JSSY02": 25, "JSST02": 25},
         {"JSSV09": 1, "JSSV13": 1, "JSSV14": 1, "JSSU14": 1})
    case("science-level2", [("Physics", "2")], {"JSSV05": 16},
         {"JSSV05": 1, "JSSV10": 1, "JSST03": 0, "JSST08": 1})
    case("combined-science", [("Combined Science: Biology + Physics", "3")], {"JSST03": 17},
         {"JSST03": 1, "JSSV05": 0})
    case("module-only", [], {"JSSV10": 17},
         {"JSSV05": 1, "JSSV10": 1, "JSST01": 0, "JSSA01": 0, "JSSA03": 0,
          "JSST08": 0, "JSSH01": 0, "JSSU40": 0, "JSSU50": 0},
         m12={"module": 2, "grade": "3"})
    case("module-with-language", [],
         {"JSSV10": 21, "JSSU40": 22, "JS9009": 22, "JS3337": 183.5, "JS3648": 183.5},
         {"JSSU40": 1, "JSSU50": 1, "JSST01": 0, "JSSA01": 0,
          "JS9009": 1, "JS3337": 0, "JS3648": 0},
         m12={"module": 1, "grade": "3"}, lang={"zh": "日語", "row": 11})
    case("module-with-history", [("History", "3")],
         {"JS3337": 162, "JS3648": 162}, {"JS3337": 1, "JS3648": 1},
         m12={"module": 2, "grade": "3"})
    # Some 2025 tables give no points for Level 1. A missing second
    # elective still blocks entry at HKMU and its SSSDP programmes.
    case("level-one", [("History", "1")],
         {"JSST02": 14, "JSSU14": 12, "JSSW01": 12, "JSSA01": 12, "JS9009": 12,
          "JSSV02": 15, "JSSY01": 15},
         {"JSST02": 0, "JSSU14": 0, "JSSV02": 0, "JS9009": 0})
    # A valid language can meet the elective minimum without adding points.
    case("japanese-n1", [],
         {"JSSV02": 21, "JSSY01": 16, "JSSC02": 12, "JSSW01": 12, "JSSH01": 12,
          "JSST02": 14, "JSSA01": 12},
         {"JSSV02": 1, "JSSY01": 1, "JSSC02": 1, "JSSW01": 1, "JSSH01": 1,
          "JSST02": 0, "JSSA01": 0}, lang={"zh": "日語", "row": 11})
    case("japanese-n3", [], {"JSSV02": 18, "JSSY01": 14, "JSSC02": 12},
         {"JSSV02": 1, "JSSY01": 0, "JSSC02": 1}, lang={"zh": "日語", "row": 13})
    # PolyU uses a language's converted points for the main five and
    # for the Level 3 threshold on the sixth-subject bonus.
    pair = [("History", "3"), ("Biology", "5**")]
    case("french-c2-bonus", pair, {"JS3000": 205.1, "JS9009": 26, "JSSU14": 26},
         {"JS3000": 1}, lang={"zh": "法語", "row": 11})
    case("urdu-e-bonus", pair, {"JS3000": 164.5, "JS9009": 22, "JSSU14": 22},
         {"JS3000": 1}, lang={"zh": "烏爾都語", "row": 17})
    return eligibility


def add_entry_cases(profiles, expected):
    """Check alternatives and named elective pools against fixed admission examples."""
    eligibility = {}

    def case(name, electives, verdicts, *, scores=None, cores=("4", "5", "4"), csd=True, module=None, lang=None):
        profiles[name] = {
            "cores": dict(zip(("chi", "eng", "math"), cores, strict=True)),
            "csd": "達標" if csd else "請選擇等級",
            "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in electives],
        }
        if module:
            profiles[name]["m12"] = {"module": module[0], "grade": module[1]}
        if lang:
            profiles[name]["lang"] = {"zh": lang[0], "row": lang[1]}
        expected[name] = scores or {}
        eligibility[name] = verdicts

    case("hku-m1-japanese", [("Biology", "3")], {"JS6004": 1, "JS6418": 1}, cores=("4", "4", "4"),
         scores={"JS6004": 23.5, "JS6418": 23.5}, module=(1, "5"), lang=("日語", 11))
    case("hku-2025-language", [("Biology", "3")], {"JS6248": 1}, cores=("5", "5", "5"),
         scores={"JS6248": 30.5}, module=(1, "5"), lang=("日語", 11))
    case("hku-required-biology", [("Biology", "3"), ("Economics", "5**"), ("History", "5**")],
         {"JS6858": 1}, scores={"JS6858": 65.5}, cores=("5**", "5**", "5**"), module=(1, "5**"))
    case("cuhk-weighted-cap", [("Physics", "3"), ("Economics", "5**"), ("Geography", "5*")],
         {"JS4601": 1}, scores={"JS4601": 39.5}, cores=("3", "4", "5"), module=(2, "4"))
    case("polyu-sixth-language", [("Physics", "5**"), ("Business, Accounting and Financial Studies", "5*")],
         {"JS3004": 1}, cores=("5*", "5**", "5*"), scores={"JS3004": 342.25}, lang=("日語", 11))
    case("hkust-median", [("History", "3"), ("Music", "2"), ("Physics", "5**"),
         ("Tourism and Hospitality Studies", "5**")], {"JS5118": 1},
         cores=("4", "5", "5**"), scores={"JS5118": 43.13})
    # JS8507 requires both languages plus three results. Maths and CSD
    # may each contribute one of those three, but CSD adds no score.
    ordinary = [("History", "2"), ("Biology", "2"), ("Music", "2")]
    for name, maths, csd, count, accepted, score in (
            ("both", "2", True, 1, 1, 10), ("maths", "2", False, 2, 1, 12),
            ("csd", "U", True, 2, 1, 10), ("neither", "U", False, 3, 1, 12),
            ("short", "U", False, 2, 0, 10), ("below", "1", True, 1, 0, 9)):
        case(f"hd-{name}", ordinary[:count], {"JS8507": accepted}, cores=("2", "2", maths),
             csd=csd, scores={"JS8507": score})
    case("hd-low-chinese", ordinary, {"JS8507": 0}, cores=("1", "2", "2"))
    case("hd-low-english", ordinary, {"JS8507": 0}, cores=("2", "1", "2"))
    case("hd-module-and-urdu", ordinary[:1], {"JS8507": 1}, cores=("2", "2", "U"),
         csd=False, module=(1, "2"), lang=("烏爾都語", 17), scores={"JS8507": 12})

    # One ordinary Category A elective is compulsory even when a module
    # or a language can meet the second requirement.
    case("module-and-japanese", [], dict.fromkeys((
        "JS2020", "JS4006", "JS4238", "JS4361", "JS4408", "JS4601", "JS4648",
        "JS4719", "JS6004", "JS6729", "JS6884"), 0), module=(2, "5"), lang=("日語", 11))
    case("module-and-history", [("History", "3")],
         {"JS2020": 1, "JS4006": 1, "JS4238": 1, "JS4361": 1, "JS4408": 1,
          "JS4550": 0, "JS4601": 1, "JS4648": 1, "JS4719": 1, "JS6004": 1,
          "JS6688": 0, "JS6729": 1, "JS6884": 1}, module=(2, "5"))
    case("module-and-biology", [("Biology", "3")],
         {"JS2410": 1, "JS2420": 0, "JS4238": 0, "JS4501": 0, "JS4550": 1,
          "JS4601": 1, "JS4648": 1, "JS4719": 1, "JS6688": 1}, module=(1, "4"))
    case("only-biology", [("Biology", "5**")],
         {"JS2410": 0, "JS4408": 0, "JS4501": 0, "JS4550": 0, "JS6688": 0})
    for history, module, result in (("4", "5", 1), ("5", "4", 0)):
        case(f"named-module-{module}", [("History", history)], {"JS4238": 1, "JS4733": result},
             cores=("4", "5", "5"), module=(2, module))
    # CUHK Medicine has its own Category C rates. The four named CUHK
    # programmes still score a language even though it cannot satisfy entry.
    bio = [("Biology", "4")]
    case("biology-and-c2", bio, {"JS2020": 1, "JS2120": 0, "JS2410": 0, "JS4408": 1,
         "JS4501": 1, "JS4502": 0, "JS4550": 0, "JS4601": 0, "JS4648": 0,
         "JS4719": 0, "JS6078": 1, "JS6602": 1}, lang=("法語", 11),
         scores={"JS2020": 24, "JS4006": 24.5, "JS4501": 23, "JS4550": 29.25, "JS4601": 31.25,
                 "JS4719": 28.5, "JS6004": 26, "JS6078": 17.5, "JS8507": 28.5})
    case("biology-and-urdu-e", bio, {"JS2020": 0, "JS4006": 1, "JS4501": 1,
         "JS6004": 0, "JS6078": 0}, lang=("烏爾都語", 17),
         scores={"JS2020": 18, "JS4006": 20.5, "JS4501": 20, "JS8507": 23.5})
    for row, points in ((11, 6), (12, 5), (13, 4)):
        case(f"medicine-n{row - 10}", bio, {"JS4501": 1, "JS4502": 0},
             lang=("日語", row), scores={"JS4501": 17 + points, "JS4502": 17 + points})
    for grade, total, result in (("5*", 40, 1), ("5", 39, 0)):
        case(f"medicine-gps-{total}", [("Biology", "5**"), ("History", "5*"), ("Chemistry", grade)],
             {"JS4501": 1, "JS4502": result}, cores=("5**", "5**", "5**"), scores={"JS4502": total})
    for label, strand in (("food", "Food Science and Technology"), ("fashion", "Fashion, Clothing and Textiles")):
        case(f"technology-{label}", [(f"Technology and Living ({strand})", "4"),
             ("History", "3")], {"JS6602": 1}, scores={"JS6602": 37.5})
    case("technology-below", [("Technology and Living (Fashion, Clothing and Textiles)", "3"),
         ("History", "4")], {"JS6602": 0})
    # CityUHK 2026 entrance table p.4 and Lingnan's 2026 guide p.2.
    # The first JS1202 route requires a science with Chemistry. The other
    # allows History at a higher Maths minimum. JS7225 always needs Maths 3.
    for level, verdict in (("2", 0), ("3", 1)):
        case(f"chemistry-history-{level}", [("Chemistry", "3"), ("History", "3")],
             {"JS1202": verdict, "JS7225": verdict, "JS7101": 1}, cores=("3", "3", level))
    case("chemistry-biology-2", [("Chemistry", "3"), ("Biology", "3")],
         {"JS1202": 1, "JS7225": 0}, cores=("3", "3", "2"))
    case("two-humanities", [("Economics", "3"), ("History", "3")],
         {"JS1000": 1, "JS1202": 0, "JS5212": 0, "JS5411": 1}, cores=("3", "3", "4"))
    # A language counts as a second elective only for some HKUST courses.
    case("physics-french", [("Physics", "3")],
         {"JS1000": 1, "JS5212": 0, "JS5411": 1, "JS7101": 1, "JS7225": 1},
         lang=("法語", 11), cores=("3", "3", "4"),
         scores={"JS1000": 20, "JS5411": 26, "JS7101": 23, "JS7225": 27.75})
    return eligibility


def check_scores(work, *, sssdp_only=False, entry_only=False):
    expected = {
        # Only the Level 3 sixth subject can earn JS5101's bonus. In CUHK
        # medicine five graded subjects plus M1 instead add half of M1.
        "edge-6th-L2": {"JS5101": 27.5, "JS4501": 24.5, "JS4502": 24.5},
        "edge-6th-L3": {"JS5101": 27.5 + 0.25 * 3, "JS4501": 25.5, "JS4502": 25.5},
        # With six graded subjects M2 upgrades the lowest grade, here Maths.
        "edge-m2": {"JS4501": 26.5, "JS4502": 26.5},
        # No M1/M2 or sciences. Vacancies stay at zero. HKUST can still
        # award a sixth-subject bonus and JS6884 a seventh-subject bonus.
        "arts": {"JS4361": 32.25, "JS6688": 16.5, "JS6729": 23.9, "JS6884": 32.05,
                 "JS5101": 17.88, "JS5212": 33.98},
        # Only one member of the two-subject science/module pool is present.
        "business": {"JS6688": 24.3},
        # JS6626 lacks a published benchmark so its displayed score uses
        # the 2026 Best 6 rule instead of the historical Best 5 placeholder.
        "sci-strong": {"JS5212": 71.48, "JS5220": 78.75, "JS6626": 43.5},
    }
    students = json.loads(Path(__file__).with_name("test_students.json").read_text(encoding="utf-8"))
    profiles = {s["name"]: s for s in students}
    # CSD never counts as a fifth/sixth graded result. Four actual grades
    # cannot unlock the half-module credit, even with attained CSD.
    profiles["medicine-four"] = {
        **profiles["edge-6th-L3"],
        "electives": [{"zh": EN_TO_ZH["Chemistry"], "grade": "3"}],
    }
    expected["medicine-four"] = {"JS4501": 18, "JS4502": 18}
    for name, original in (("medicine-four-no-csd", "medicine-four"),
                           ("medicine-five-no-csd", "edge-6th-L3"),
                           ("medicine-six-no-csd", "edge-m2")):
        profiles[name] = {**profiles[original], "csd": "請選擇等級"}
        expected[name] = {code: expected[original][code] for code in ("JS4501", "JS4502")}
    # M2 at Level 2, weighted ×1.5, ties Level 3 Chinese. Using M2 in
    # the main five leaves Chinese available for the sixth-subject bonus.
    profiles["HKUST-module-tie"] = {
        "cores": {"chi": "3", "eng": "4", "math": "3"},
        "m12": {"module": 2, "grade": "2"},
        "electives": [{"zh": EN_TO_ZH["Music"], "grade": "5"},
                      {"zh": EN_TO_ZH["History"], "grade": "4"}],
    }
    better_of = ("JS5312", "JS5331", "JS5332", "JS5822")
    expected["HKUST-module-tie"] = dict.fromkeys(better_of, 27.63)
    # Japanese N1 is row 11 of the template's Category C input scale.
    profiles["HKUST-japanese"] = {
        "cores": {"chi": "3", "eng": "3", "math": "3"},
        "lang": {"zh": "日語", "row": 11},
        "electives": [{"zh": EN_TO_ZH["Physics"], "grade": "3"}],
    }
    expected["HKUST-japanese"] = {"JS5212": 21, "JS5300": 18, "JS5312": 19.5, "JS5812": 26.5}
    # The legacy template's approximate lookup used an unsorted CEFR
    # scale and omitted Urdu. Both programmes can count one language.
    for name, language, row, points in (("French-C2", "法語", 11, 8.5), ("Urdu-B++", "烏爾都語", 12, 5.5)):
        profiles[name] = {
            "cores": {"chi": "3", "eng": "4", "math": "3"},
            "lang": {"zh": language, "row": row},
            "electives": [{"zh": EN_TO_ZH["Physics"], "grade": "3"}],
        }
        expected[name] = {"JS5411": 18.5 + points, "JS5812": 20 + points}
    profiles["HKUST-better-of"] = {
        "cores": {"chi": "5", "eng": "4", "math": "3"},
        "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in
                      [("Music", "5"), ("History", "4"), ("Physics", "2")]],
    }
    expected["HKUST-better-of"] = dict.fromkeys(better_of, 29.5)
    # One science suffices for entry to JS5101, but its second science
    # position scores zero. A sixth result still unlocks the bonus.
    profiles["HKUST-one-science"] = {
        "cores": {"chi": "4", "eng": "4", "math": "4"},
        "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in
                      [("Biology", "4"), ("Economics", "5**"), ("History", "4")]],
    }
    expected["HKUST-one-science"] = {"JS5101": 21.5}
    profiles["HKUST-one-science-five"] = {
        **profiles["HKUST-one-science"],
        "electives": profiles["HKUST-one-science"]["electives"][:2],
    }
    expected["HKUST-one-science-five"] = {"JS5101": 20.5}
    # Only two positions remain after the required cores. For JS5101 both
    # require science, so History cannot move to the third, open position.
    profiles["HKUST-history-only"] = {
        "cores": {"chi": "4", "eng": "4", "math": "4"},
        "electives": [{"zh": EN_TO_ZH["History"], "grade": "5**"}],
    }
    expected["HKUST-history-only"] = {"JS5101": 8, "JS5212": 24.5}
    # Two stronger sciences outrank M1 in JS6688's shared pool. The remaining
    # place goes to Chinese, yielding 4 + 4 + 1.2 × (7 + 5.5) + 8.5.
    profiles["JS6688-low-module"] = {
        "cores": {"chi": "5**", "eng": "4", "math": "4"},
        "m12": {"module": 1, "grade": "1"},
        "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in
                      [("Chemistry", "5*"), ("Biology", "5"), ("Physics", "4")]],
    }
    expected["JS6688-low-module"] = {"JS6688": 31.5}
    # HKU 2025 weighting table 9 includes both modules in the ×2 pool.
    for module in (1, 2):
        name = f"JS6602-M{module}"
        profiles[name] = {
            "cores": {"chi": "3", "eng": "4", "math": "4"},
            "m12": {"module": module, "grade": "5**"},
            "electives": [{"zh": EN_TO_ZH[s], "grade": g} for s, g in
                          [("Chemistry", "4"), ("Biology", "3"), ("Physics", "3")]],
        }
        expected[name] = {"JS6602": 53}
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
    if sssdp_only or entry_only:
        expected.clear()
    eligibility = {} if entry_only else add_sssdp_cases(profiles, expected)
    if not sssdp_only:
        eligibility.update(add_entry_cases(profiles, expected))
    # The selected programme's explanation must show the same converted
    # points and weights used for the total. Row 49 marks counted subjects.
    details = {} if entry_only else {
        "thei-physical-education": ("JSSV14", {"I49": 1, "I51": "公社科", "I52": 2, "I53": 1,
                                              "I54": 2, "K52": 7, "K53": 2, "K54": 14}),
        "module-with-language": ("JS3337", {"I51": None, "I52": None, "I53": None, "I54": None,
                                            "O52": 8.5, "O53": 5, "O54": 42.5}),
        "level-one": ("JS9009", {"I51": None, "K52": 0, "K54": 0}),
        "french-c2-bonus": ("JSST02", {"I49": 0, "I52": 2}),
    }
    for name, (code, _) in details.items():
        profiles[name]["detail_code"] = code
    workbook = work / "calculator.xlsx"

    # Reuse the generator and fixtures while leaving the normal build and user profile alone.
    with patch.object(build_2026_excel, "OUTPUT_XLSX", workbook):
        build_2026_excel.main()
    codes = {code for checks in [*expected.values(), *eligibility.values()] for code in checks}
    validate.trim_copy(workbook, codes, include_eligibility=True, include_details=bool(details))
    inputs = [work / f"{name}.xlsx" for name in expected]
    for path in inputs:
        validate.write_input(profiles[path.stem], path, workbook)
    output = validate.recalc(inputs, work)
    for name, checks in expected.items():
        wb = openpyxl.load_workbook(output / f"{name}.xlsx", read_only=True, data_only=True)
        try:
            rows = wb["計分版"].iter_rows(min_row=ENGINE_DATA_START_ROW, max_col=10, values_only=True)
            scores = {r[0]: (n, r[9]) for n, r in enumerate(rows) if r[0]}
            for programme, expected_score in checks.items():
                _, score = scores[programme]
                if not isinstance(score, (int, float)) or abs(score - expected_score) > 1e-6:
                    raise AssertionError(f"{programme} {name}: expected {expected_score}, got {score}")
                print(f"{programme} {name}: {score:.3f}")
            if name in eligibility:
                verdicts = [r[0] for r in wb["入學要求"].iter_rows(
                    min_row=ELIG_DATA_START_ROW, min_col=26, max_col=26, values_only=True)]
                for programme, expected_pass in eligibility[name].items():
                    index, _ = scores[programme]
                    actual = verdicts[index]
                    if type(actual) not in (int, float) or actual != expected_pass:
                        raise AssertionError(f"{programme} {name}: entry expected {expected_pass}, got {actual}")
                    print(f"{programme} {name} entry: {actual}")
            if name in details:
                programme, expected_cells = details[name]
                for address, value in expected_cells.items():
                    actual = wb["All in One"][address].value
                    if actual != value:
                        raise AssertionError(f"{programme} {name} {address}: expected {value}, got {actual}")
                    print(f"{programme} {name} {address}: {actual}")
        finally:
            wb.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    subset = parser.add_mutually_exclusive_group()
    subset.add_argument("--sssdp-only", action="store_true", help="Run only the SSSDP score and entry cases")
    subset.add_argument("--entry-only", action="store_true", help="Run the named elective and alternative entry cases")
    args = parser.parse_args()
    with TemporaryDirectory() as temp:
        check_scores(Path(temp), sssdp_only=args.sssdp_only, entry_only=args.entry_only)
