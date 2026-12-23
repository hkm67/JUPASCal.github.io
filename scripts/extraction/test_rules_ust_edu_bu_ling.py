"""Four-school admission rules checked against the archived JUPAS publications."""
from collections import Counter
from copy import deepcopy
import unittest

import pdfplumber

from admission_cycle import BASELINE, REFERENCE, read
from eduhk_2027_sources import ARCHIVE as EDU_ARCHIVE, PAGE as EDU_CALCULATOR, scenarios
from hkbu_2027 import _check_calculator, _weights
from hkust_oracle import profiles
from review_cycle import benchmark, revised_scores
from rules_ust_edu_bu_ling import REG, SOURCES, _check_electives, build
from stage_2026_scores import READERS


CHI, ENG, MATH, CSD = REG["core"]
URDU = REG["category_c"][-1]
M1, M2 = REG["math_extended"]["module_1"], REG["math_extended"]["module_2"]


class FourSchoolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        archive = REFERENCE / "JUPAS"
        cls.roster = read(archive / "roster.json")
        cls.details = read(archive / "details_2027.json")
        baseline = {p["jupas_code"]: p for p in read(BASELINE)}
        scores = {}
        for institution in SOURCES:
            with pdfplumber.open(archive / f"{institution}_2026.pdf") as pdf:
                scores.update(READERS[institution](pdf))
                if institution == "EdUHK":
                    revised = revised_scores(pdf)
        cls.review = {c: benchmark(c, r["institution"], scores, revised)
                      for c, r in cls.roster.items() if r["institution"] in SOURCES}
        cls.rows = build(cls.roster, cls.details, cls.review, baseline)

    def test_complete_coverage_and_correct_comparison_year(self):
        self.assertEqual(Counter(self.roster[c]["institution"] for c in self.rows),
                         {"HKUST": 34, "HKBU": 22, "LingnanU": 23, "EdUHK": 26})
        self.assertEqual({c for c, p in self.review.items() if p["basis"] == "no history"},
                         {"JS2010", "JS2030", "JS2050", "JS5712"})
        self.assertEqual({c for c, p in self.review.items() if p["basis"] == "recalculated"},
                         {"JS8012", "JS8702"})
        known = set(REG["core"] + REG["category_a"] + REG["category_b"] + REG["category_c"] + [M1, M2])
        for code, row in self.rows.items():
            with self.subTest(code=code):
                self.assertTrue(row["evidence"])
                for year in (2026, 2027):
                    self.assertEqual(row[f"formula_{year}_id"], "best5")
                    self.assertLessEqual(row[f"subject_weights_{year}"].keys(), known)
                    for pool in row[f"best_of_weights_{year}"]:
                        self.assertLessEqual(set(pool["subjects"]), known)
                for field in ("apl_policy", "entry_apl_policy"):
                    if isinstance(row.get(field), list):
                        self.assertLessEqual(set(row[field]), set(REG["category_b"]))
                self.assertEqual(set(row["score_conversion_table"]["category_c_by_language"]),
                                 set(REG["category_c"]))
                if self.review[code]["scoring_basis_year"] == 2027:
                    self.assertEqual(row["subject_weights_2026"], row["subject_weights_2027"])
                    self.assertEqual(row["best_of_weights_2026"], row["best_of_weights_2027"])

    def test_hkust_full_rules_and_inherited_strategy(self):
        ust = {c: p for c, p in self.rows.items() if c.startswith("JS5")}
        self.assertEqual(ust["JS5712"]["hkust_formula_steps"], ust["JS5812"]["hkust_formula_steps"])
        self.assertEqual({c for c, p in ust.items() if "category_c_policy" not in p},
                         {"JS5411", "JS5712", "JS5812"})
        self.assertEqual({c for c, p in ust.items() if p["hkust_formula_steps"][-1]["type"] == "better_of"},
                         {"JS5312", "JS5331", "JS5332", "JS5822"})
        self.assertIn("Design and Applied Technology", ust["JS5711"]["min_requirements_2027"]["elect1"]["subjects"])
        self.assertTrue(ust["JS5711"]["review_flags"])
        science = ust["JS5901"]["hkust_formula_steps"][2]["weights"]
        self.assertEqual(science[0], {"subjects": ["Biology", "Chemistry", "Physics"], "weight": 2})
        self.assertEqual(science[1]["weight"], 1)
        for row in ust.values():
            bonus = row["entry_constraints"][-1]
            self.assertEqual(bonus["bonus_percentage"], 5)
            self.assertEqual("Category B" in bonus["bonus_eligible_categories"], row["apl_bonus_only"])

    def test_hkust_random_samples_are_reproducible_and_valid(self):
        full = profiles(extended=True)
        self.assertEqual(profiles(), full[:61])
        self.assertEqual(full, profiles(extended=True))
        self.assertEqual(len(full), 381)
        self.assertEqual(len({tuple(sorted(g.items())) for g in full}), len(full))
        for g in full:
            self.assertLessEqual(len(g.keys() - {M1, M2}), 8)
            self.assertLessEqual(len(g.keys() & {M1, M2}), 1)
            self.assertLessEqual(sum(s.startswith("Technology and Living") for s in g), 1)
            self.assertEqual(g[CSD], "A")
            self.assertFalse(any(s.startswith(("Combined Science", "Integrated Science")) for s in g))
            for s in set(g) & set(REG["category_c"]):
                self.assertIn(g[s], self.rows["JS5101"]["score_conversion_table"]["category_c_by_language"][s])

    def test_eduhk_revised_weights_and_original_publication(self):
        for code, subject, old, new, scores in [
            ("JS8012", "Geography", 1.5, 1.75, {"lq": 26.5, "median": 27.5}),
            ("JS8702", "Physics", 1.2, 1.6, {"lq": 26.4, "median": 26.6}),
        ]:
            row = self.rows[code]
            self.assertEqual(self.review[code]["comparison"], scores)
            self.assertEqual(row["subject_weights_2026_official"][subject], old)
            self.assertEqual(row["subject_weights_2026"][subject], new)
        self.assertEqual(self.rows["JS8702"]["subject_weights_2027"][M1], 1.4)
        for code in ("JS8007", "JS8013"):
            pool, = self.rows[code]["best_of_weights_2027"]
            self.assertEqual((pool["count"], pool["weight"]), (1, 1.5))
            self.assertTrue(set(pool["subjects"]) & set(REG["category_a"]))
            self.assertTrue(set(pool["subjects"]) & set(REG["category_b"]))
        self.assertNotIn("Cultural and Creative Product Design", self.rows["JS8687"]["subject_weights_2026"])
        self.assertEqual(self.rows["JS8687"]["subject_weights_2027"]["Cultural and Creative Product Design"], 1.5)

    def test_eduhk_higher_diploma(self):
        row = self.rows["JS8507"]
        minimum = row["min_requirements_2027"]
        self.assertEqual(row["apl_max"], 2)
        paths = [minimum, *minimum["alternatives"]]
        self.assertEqual({("math" in p, "csd" in p, p["elect1"]["count"]) for p in paths},
                         {(True, True, 1), (True, False, 2), (False, True, 2), (False, False, 3)})
        self.assertEqual(row["score_conversion_table"]["category_a"]["A"], 0)
        self.assertTrue(row["review_flags"])
        data = read(EDU_ARCHIVE)
        self.assertEqual(data["source"], EDU_CALCULATOR)
        self.assertIn(data["source"], row["evidence"])
        for (code, electives), case in zip(scenarios(), data["cases"], strict=True):
            self.assertEqual(case["code"], code)
            self.assertLessEqual(electives.items(), case["grades"].items())

    def test_hkbu_specific_weights_and_reference_only_means(self):
        self.assertEqual(self.rows["JS2660"]["subject_weights_2026"]["Health Management and Social Care"], 1.3)
        self.assertEqual(self.rows["JS2660"]["subject_weights_2027"]["Health Management and Social Care"], 1.5)
        self.assertNotIn(CHI, self.rows["JS2950"]["subject_weights_2027"])
        new = self.rows["JS2960"]["subject_weights_2027"]
        self.assertEqual(new[MATH], 1.2)
        self.assertEqual(new["Technology and Living (Fashion, Clothing and Textiles)"], 1.1)
        self.assertNotIn("Technology and Living (Food Science and Technology)", new)
        for code in ("JS2030", "JS2050"):
            ref = self.rows[code]["predecessor_reference"]
            self.assertEqual((ref["code"], ref["scores"]), ("JS2060", {"mean": 20.75}))
            self.assertIsNone(self.review[code]["comparison"])
        for code in ("JS2110", "JS2120"):
            self.assertEqual(self.rows[code]["category_c_policy"], "none")
            self.assertIsNone(self.rows[code]["entry_category_c_policy"])

    def test_hkbu_apl_legacy_courses_and_open_questions(self):
        for code, n in (("JS2310", 87), ("JS2370", 101)):
            row = self.rows[code]
            self.assertEqual(len(row["apl_policy"]), n)
            self.assertTrue(row["review_flags"])
        self.assertEqual(self.rows["JS2370"]["entry_apl_policy"], "any")
        journalism = self.rows["JS2310"]
        self.assertEqual(len(journalism["entry_apl_policy"]), 77)
        self.assertNotIn("Modern Logistics Studies", journalism["entry_apl_policy"])
        self.assertIn("Cybersecurity", journalism["entry_apl_policy"])
        self.assertEqual(journalism["subject_weights_2027"]["AI in Business"], 1.25)
        self.assertEqual(journalism["subject_weights_2027"]["Cultural and Creative Product Design"], 1.1)
        self.assertEqual(len(journalism["subject_weights_2027"].keys() & set(REG["category_b"])), 31)
        old = self.rows["JS2310"]["subject_weights_2026"]
        self.assertEqual((old["AI in Business"], old["Applied Psychology"]), (1.3, 1.25))
        self.assertEqual(len(old.keys() & set(REG["category_b"])), 21)
        self.assertEqual(self.rows["JS2025"]["entry_apl_policy"], "none")
        film = self.rows["JS2330"]["entry_apl_policy"]
        self.assertEqual(len(film), 26)
        self.assertTrue({"Film and Video Studies", "Film Production", "Cultural and Creative Product Design"} <= set(film))

    def test_lingnan_all_courses_and_specific_recognition(self):
        self.assertEqual(self.rows["JS7225"]["min_requirements_2027"]["math"], "3")
        self.assertEqual(self.rows["JS7225"]["subject_weights_2026"]["Chemistry"], 2)
        self.assertEqual(self.rows["JS7225"]["subject_weights_2027"]["Chemistry"], 1.5)
        self.assertEqual(self.rows["JS7123"]["subject_weights_2027"]["Geography"], 1.5)
        self.assertIn("Cybersecurity", self.rows["JS7225"]["entry_apl_policy"])
        self.assertIn("Cybersecurity", self.rows["JS7301"]["entry_apl_policy"])
        self.assertIn("New Media Communication Strategies", self.rows["JS7101"]["entry_apl_policy"])
        self.assertNotIn("KOL Marketing and Generative AI", self.rows["JS7606"]["entry_apl_policy"])
        weights = self.rows["JS7214"]["subject_weights_2027"]
        self.assertEqual(weights["Modern Logistics Studies"], 1.3)
        self.assertEqual(weights["Practical Accounting for SMEs"], 1.3)
        self.assertNotIn("Practical Accounting for SMEs", self.rows["JS7214"]["apl_policy"])
        self.assertIn("Food Innovation and Science", self.rows["JS7214"]["apl_policy"])
        self.assertEqual(self.rows["JS7214"]["entry_apl_policy"], "any")
        self.assertEqual(len(weights.keys() & set(REG["category_b"])), 19)
        self.assertNotIn("Applied Psychology", weights)
        self.assertEqual(self.rows["JS7101"]["score_conversion_table"]["category_c_by_language"][URDU]["C"], 3)
        self.assertNotIn("C", self.rows["JS7101"]["entry_score_conversion_table"]["category_c_by_language"][URDU])

    def test_multiple_elective_weights_and_caps(self):
        for code, count, subject in [
            ("JS2340", 5, "The Essentials of Theatre Arts"),
            ("JS2660", 9, "Rehabilitation Care Practice"),
            ("JS2910", 8, "AI in Business"),
        ]:
            row = self.rows[code]
            weights = row["subject_weights_2027"]
            self.assertEqual(len(weights.keys() & set(REG["category_b"])), count)
            self.assertEqual(weights[subject], 1.2)
            self.assertNotIn(subject, row["subject_weights_2026"])
            self.assertEqual((row["apl_max"], row["apl_eligibility_max"]), (2, 1))
            self.assertEqual((row["category_c_max"], row["category_c_eligibility_max"]), (3, 1))
        self.assertEqual(len(self.rows["JS2620"]["entry_apl_policy"]), 9)
        self.assertTrue(self.rows["JS2620"]["review_flags"])
        row = self.rows["JS7214"]
        self.assertEqual((row["apl_max"], row["apl_eligibility_max"]), (2, 1))
        self.assertEqual((row["category_c_max"], row["category_c_eligibility_max"]), (4, 2))

    def test_conflicts_are_not_silently_accepted(self):
        bad = deepcopy(self.details["JS2410"])
        bad["requirements"]["programme_electives"][0]["min_level"] = "5"
        with self.assertRaises(ValueError):
            _check_electives("JS2410", bad, self.rows["JS2410"]["min_requirements_2027"])
        with self.assertRaises(ValueError):
            _weights("UNSEEN (x2)")
        with self.assertRaises(ValueError):
            _check_calculator({"JS2010": {}, "JS2025": {}}, [])


if __name__ == "__main__":
    unittest.main()
