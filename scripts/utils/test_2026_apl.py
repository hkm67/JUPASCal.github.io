"""Check 2026 Applied Learning policies independently of the data builder."""
import json
from pathlib import Path
import re
import unittest

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[2]
ARCHIVE = ROOT / "Reference(2026)"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def historical_courses(code):
    # JS3243 compares against its predecessor. JS3160 has no historical
    # results, so both of its calculator views use the 2026 subject table.
    previous = "JS3241" if code == "JS3243" else code
    year = 2026 if code == "JS3160" else 2025
    table = PdfReader(ARCHIVE / f"PolyU/{year}_{previous}_SW.pdf")
    for page in table.pages:
        for line in (page.extract_text() or "").splitlines():
            match = re.fullmatch(r"(.+?)\s+(5|7|10)", line.strip())
            if match:
                yield match[1], int(match[2])


class AppliedLearningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        records = read(ROOT / "data/processed/JUPAS_2026_Unified_Data.json")
        cls.programmes = {p["jupas_code"]: p for p in records}

    def test_recalculated_benchmarks_keep_the_entry_weights(self):
        # ApL expansion runs after the comparison fields have been aligned.
        # It must preserve that alignment, including the single shared premium
        # for EdUHK JS8007 and JS8013. Official 2025 facts are separate.
        for code, row in self.programmes.items():
            if not (row.get("score_basis") or "").endswith("_2026_recalculated"):
                continue
            for field in ("subject_weights", "best_of_weights"):
                with self.subTest(code=code, field=field):
                    self.assertEqual(row[f"{field}_2025"], row[f"{field}_2026"])
        for code in ("JS8007", "JS8013"):
            row = self.programmes[code]
            self.assertEqual(row["score_basis"], "eduhk_2026_recalculated")
            self.assertEqual(row["subject_weights_2025"], {})
            self.assertEqual(row["best_of_weights_2025_official"], [])
            pool, = row["best_of_weights_2025"]
            self.assertEqual((pool["count"], pool["weight"]), (1, 1.5))
            self.assertCountEqual(pool["subjects"], row["subject_weights_2025_official"].keys())

    def test_thei_entry_lists_match_linked_programmes(self):
        listings = {p["jupas_code"]: p for p in read(ROOT / "data/raw/jupas_programme_details_2026.json")}
        courses = read(ARCHIVE / "SSSDP/thei_apl_2026.json")
        counts = {"01": 23, "02": 1, "04": 4, "05": 3, "07": 35, "09": 5, "10": 5, "13": 5, "14": 6}
        for suffix in [*counts, "03", "08"]:
            code = "JSSV" + suffix
            row = self.programmes[code]
            self.assertIn(courses[code]["source"], listings[code]["programme_websites"])
            self.assertEqual(row["apl_policy"], "any")
            if suffix in counts:
                self.assertEqual(len(row["entry_apl_policy"]), counts[suffix])
                self.assertTrue(set(row["entry_apl_policy"]).issubset(courses[code]["apl_policy"]))
            else:
                self.assertNotIn("entry_apl_policy", row)
        self.assertEqual(self.programmes["JSSV02"]["entry_apl_policy"], ["Animal Care"])

    def test_polyu_comparison_and_entry(self):
        registry = read(ROOT / "data/raw/subjects.canonical.json")
        active = {name.casefold(): name for name in registry["category_b"]
                  if registry["category_b_available_from"].get(name, 0) <= 2026
                  and name not in registry["category_b_legacy_codes"]}
        active["esports technology"] = "eSports Technology and Management"

        def listed(rows):
            weights = {}
            for raw, weight in rows:
                key = raw.replace("ApL (", "Applied Learning (").replace("–", "-").casefold()
                if key in active:
                    weights[active[key]] = weight
            return weights

        feed = read(ARCHIVE / "PolyU/polyu_drupal_settings.json")
        self.assertEqual(int(feed["year"]), 2026)
        totals = [0, 0, 0]
        changed = set()
        for code, row in self.programmes.items():
            if row["institution"] != "PolyU":
                continue
            before = listed(historical_courses(code))
            after = listed((r["Subject Name"], int(r["Subject Weighting"]))
                           for r in feed["data"][code] if r["Subject Category"].startswith("Category B:"))
            totals[0] += 1
            totals[1] += len(before)
            totals[2] += len(after)
            if "entry_apl_policy" in row:
                changed.add(code)
            for year, expected, policy in [
                (2025, before, row["apl_policy"]),
                (2026, after, row.get("entry_apl_policy", row["apl_policy"])),
            ]:
                with self.subTest(code=code, year=year):
                    self.assertEqual(policy, sorted(expected) or "none")
                    actual = row[f"subject_weights_{year}"]
                    self.assertEqual({s: actual[s] for s in set(active.values()) & actual.keys()}, expected)
        self.assertEqual(totals, [46, 117, 129])
        self.assertEqual(changed, {"JS3005", "JS3008", "JS3150", "JS3237", "JS3255", "JS3290"})

    def test_legacy_film_course_is_distinct(self):
        # B609 occurs alone for these three. JS3050 and JS3569 list both
        # B609 and B702. CUHK's ApL recognition is advisory only.
        for code in ("JS2025", "JS4386", "JS3240"):
            self.assertNotIn("Film and Transmedia", self.programmes[code]["apl_policy"])
        self.assertTrue(self.programmes["JS4386"]["apl_advisory_only"])
        for code, weight in (("JS3240", 5), ("JS3050", 5), ("JS3569", 10)):
            row = self.programmes[code]
            self.assertEqual(row["subject_weights_2026"]["Film and Video Studies"], weight)
            self.assertEqual("Film and Transmedia" in row["apl_policy"], code != "JS3240")


if __name__ == "__main__":
    unittest.main()
