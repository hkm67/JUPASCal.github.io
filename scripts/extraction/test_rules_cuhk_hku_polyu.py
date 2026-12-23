"""Offline regression tests for the two scoring years and 2027 requirements."""
from collections import Counter
import unittest

from admission_cycle import BASELINE, CONFIG, REFERENCE, read
from collect_cuhk_hku_polyu_cases import SEEDS, SITES, profiles
from review_cycle import benchmark
from rules_cuhk_hku_polyu import (
    CHI, ENG, MATH, M1, M2, ICT, URDU, SUBJECTS, CU_MED, HKU_MED, build, check_core, combine,
    hku_recipe, hku_subjects, polyu_recipe,
)


class RuleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        archive = REFERENCE / "JUPAS"
        cls.roster = read(archive / "roster.json")
        cls.details = read(archive / "details_2027.json")
        baseline = {r["jupas_code"]: r for r in read(BASELINE)}
        missing = {c for codes in CONFIG["unpublished"].values() for c in codes}
        published = {c: {"median": 1} for c in baseline if c not in missing}
        cls.review = {c: benchmark(c, r["institution"], published, {}) for c, r in cls.roster.items()}
        cls.rows = build(cls.roster, cls.details, cls.review, baseline, stage=archive)

    def test_two_complete_recipes_per_programme(self):
        self.assertEqual(Counter(self.roster[c]["institution"] for c in self.rows),
                         {"CUHK": 73, "HKU": 60, "PolyU": 47})
        known = set(SUBJECTS["core"] + SUBJECTS["category_a"] + SUBJECTS["category_b"]
                    + SUBJECTS["category_c"] + [M1, M2, SUBJECTS["legacy_core"]])
        for code, row in self.rows.items():
            with self.subTest(code=code):
                self.assertTrue(row["evidence"])
                self.assertTrue(all(url.startswith("https://") for url in row["evidence"]))
                self.assertFalse(row.get("unmapped_apl"))
                self.assertFalse(row.get("entry_unmapped_apl"))
                by_language = row["score_conversion_table"]["category_c_by_language"]
                self.assertEqual(set(by_language), set(SUBJECTS["category_c"]))
                self.assertEqual(sum(map(len, by_language.values())), 31)
                for year in (2026, 2027):
                    self.assertIn(row[f"formula_{year}_id"], ("best5", "best6"))
                    self.assertTrue(row[f"formula_{year}"])
                    self.assertFalse(set(row[f"subject_weights_{year}"]) - known)
                    for pool in row[f"best_of_weights_{year}"]:
                        self.assertTrue(pool["subjects"])
                        self.assertFalse(set(pool["subjects"]) - known)
                if self.review[code]["comparison"] is None:
                    self.assertEqual(row["formula_2026"], row["formula_2027"])
                    self.assertEqual(row["subject_weights_2026"], row["subject_weights_2027"])
                    self.assertEqual(row["calculation_constraints"], row["entry_constraints"])

    def test_profiles_and_provenance_match_the_captures(self):
        self.assertEqual(len(set(SEEDS)), 20)
        for school, (source, year) in SITES.items():
            cases = read(REFERENCE / school / "calculator_cases.json")
            self.assertEqual((cases["source"], cases["basis_year"]), (source, year))
            self.assertEqual(cases["grades"], profiles(school))
            self.assertEqual(cases["seeds"], SEEDS)
            self.assertEqual(set(cases["totals"]),
                             {code for code, row in self.roster.items()
                              if row["institution"] == school and code != "JS4472"})
        legacy = read(REFERENCE / "HKU/ls_calculator_cases.json")
        self.assertEqual(legacy["url"], SITES["HKU"][0])
        self.assertEqual(legacy["results"].keys(), read(REFERENCE / "HKU/calculator_cases.json")["totals"].keys())

    def test_language_and_applied_learning_limits(self):
        for code, row in self.rows.items():
            school = self.roster[code]["institution"]
            self.assertEqual(row["category_c_max"], 4 if school == "PolyU" else 1)
            if school == "PolyU":
                self.assertEqual(row["apl_max"], 1)
            elif school == "HKU":
                self.assertEqual(row["apl_policy"], "none")
            else:
                self.assertIn("extra languages", " ".join(row["review_flags"]))
                if row.get("apl_policy"):
                    self.assertTrue(row["apl_advisory_only"])

    def test_cuhk_calculator_is_previous_year(self):
        robotics = self.rows["JS4472"]
        self.assertEqual(robotics["subject_weights_2027"]["Physics"], 1.75)
        self.assertEqual(robotics["subject_weights_2027"][ICT], 1.25)
        self.assertEqual(robotics["min_requirements_2027"]["math"], "4")
        self.assertIn("Cybersecurity", robotics["apl_policy"])
        education = self.rows["JS4361"]
        def science_pool(year):
            return next(p for p in education[f"best_of_weights_{year}"] if "Physics" in p["subjects"])
        self.assertEqual(set(science_pool(2027)["subjects"]) - set(science_pool(2026)["subjects"]),
                         {"Biology", "Chemistry", "Geography"})
        self.assertEqual(science_pool(2027)["weight"], 1.5)
        self.assertEqual(self.rows["JS4898"]["subject_weights_2026"], {})
        self.assertEqual(self.rows["JS4898"]["subject_weights_2027"], {ENG: 1.3})
        self.assertEqual(self.rows["JS4903"]["calculation_constraints"][0]["subjects"], [ENG])

    def test_cuhk_special_cases(self):
        self.assertEqual(self.rows["JS4601"]["entry_constraints"],
                         [dict(type="max_weighted_subjects", limit=3, order="weighted_score")])
        self.assertEqual(self.rows["JS4525"]["min_requirements_2027"]["elect1"]["subjects"], ["Chemistry"])
        self.assertEqual(self.rows["JS4725"]["min_requirements_2027"]["eng"], "3")
        med = self.rows["JS4502"]
        self.assertEqual(med["extra_eligibility"], dict(min_total=40, min_top_grade_count=4, top_grade="5**"))
        self.assertEqual(med["score_conversion_table"]["category_a"]["5**"], 7)
        self.assertEqual(med["score_conversion_table"]["category_c_by_language"][URDU]["A++"], 6)
        self.assertEqual(med["entry_constraints"][-1]["type"], "m1m2_half_replacement")
        self.assertNotIn("Any", med["min_requirements_2027"]["elect2"]["subjects"])
        self.assertIn(CU_MED, med["evidence"])
        self.assertIn("seventh subject", " ".join(med["review_flags"]))
        self.assertEqual(med["retake"]["penalty"], "6% to 10%")
        self.assertEqual(self.rows["JS4361"]["retake"]["penalty"], "5% or less")
        self.assertEqual(self.rows["JS4238"]["min_requirements_2027"]["alternatives"][0]["elect1"]["grade"], "5")

    def test_hku_annual_changes_and_retake_policies(self):
        arts = self.rows["JS6274"]
        self.assertEqual(arts["subject_weights_2026"][CHI], 1.5)
        self.assertEqual(arts["subject_weights_2027"][CHI], 2)
        self.assertEqual(arts["entry_constraints"][0]["subjects"], [ENG, CHI])
        self.assertIn({"type": "best_of_math_extended_or_category_c"}, arts["entry_constraints"])
        ai = self.rows["JS6298"]
        self.assertEqual(ai["min_requirements_2027"]["eng"], "4")
        self.assertEqual(ai["subject_weights_2026"], {ENG: 2, MATH: 1.5})
        self.assertEqual(ai["best_of_weights_2026"][0]["count"], 2)
        self.assertFalse(ai["subject_weights_2027"] or ai["best_of_weights_2027"])
        self.assertTrue(self.rows["JS6626"]["entry_retake"]["excludes_repeaters"])
        self.assertIsNone(self.rows["JS6626"]["retake"]["penalty"])
        mbbs = self.rows["JS6456"]
        self.assertEqual(mbbs["entry_retake"]["penalty"], "10%")
        self.assertEqual(mbbs["entry_retake"]["consideration"], "Latest results in year 2025, 2026 and 2027")
        self.assertNotIn("excludes_repeaters", mbbs["entry_retake"])
        self.assertIn("latest attempt", " ".join(mbbs["review_flags"]))
        self.assertEqual(mbbs["entry_retake"]["source"], HKU_MED)
        self.assertEqual(self.rows["JS6626"]["entry_retake"]["source"], HKU_MED)
        self.assertTrue(self.rows["JS6107"]["entry_retake"]["unquantified_penalty"])
        self.assertNotIn("excludes_repeaters", self.rows["JS6133"]["retake"])
        self.assertEqual(self.rows["JS6133"]["min_requirements_2027"]["eng"], "4")

    def test_hku_subject_pools(self):
        for code in ("JS6119", "JS6901"):
            sciences = ["Biology", "Chemistry", "Physics"]
            for year in (2026, 2027):
                self.assertEqual(self.rows[code][f"best_of_weights_{year}"], [])
                self.assertEqual([self.rows[code][f"subject_weights_{year}"][s] for s in sciences], [1.5] * 3)
            self.assertIn(dict(type="compulsory_subject_pool", count=1, reserve=True, subjects=sciences),
                          self.rows[code]["entry_constraints"])
        innovation = self.rows["JS6602"]["subject_weights_2027"]
        for year in (2026, 2027):
            self.assertEqual(self.rows["JS6602"][f"subject_weights_{year}"][SUBJECTS["legacy_core"]], 1.5)
        self.assertEqual(innovation[CHI], 1.5)
        self.assertEqual(innovation["Technology and Living (Fashion, Clothing and Textiles)"], 2)
        self.assertEqual(innovation["Economics"], 1.5)
        self.assertEqual(innovation["Physics"], 2)
        self.assertEqual(self.rows["JS6858"]["formula_2027_id"], "best6")
        self.assertEqual(len(self.rows["JS6858"]["best_of_weights_2027"]), 2)
        self.assertEqual(self.rows["JS6884"]["entry_constraints"][-1]["type"], "round_contributions")
        self.assertEqual(self.rows["JS6688"]["min_requirements_2027"]["elect2"]["subjects"],
                         self.rows["JS6688"]["min_requirements_2027"]["elect1"]["subjects"])

    def test_polyu_formula_and_apl(self):
        lang = self.rows["JS3240"]
        self.assertIn({"type": "compulsory_subjects", "subjects": [CHI, ENG]}, lang["calculation_constraints"])
        self.assertEqual(lang["entry_constraints"], [dict(type="bonus_6th", multiplier=0.1, polyu_style=True)])
        self.assertEqual(lang["subject_weights_2026"][CHI], 10)
        self.assertEqual(lang["subject_weights_2027"][CHI], 7)
        self.assertEqual(self.rows["JS3170"]["apl_policy"], "none")
        self.assertIn("AI and Robotics", self.rows["JS3170"]["entry_apl_policy"])
        self.assertEqual(self.rows["JS3997"]["apl_policy"], ["Environmental Engineering"])
        self.assertEqual(lang["score_conversion_table"]["category_c_by_language"][URDU]["E"], 2)
        self.assertEqual(lang["category_c_eligibility_levels"][URDU]["E"], 3)

    def test_language_scales_and_film_course_codes(self):
        def levels(code):
            return {s.split(":")[0]: v for s, v in self.rows[code]["score_conversion_table"]["category_c_by_language"].items()}
        self.assertEqual(levels("JS4501")["French"]["C2"], 6)
        self.assertEqual(levels("JS4472")["French"]["C2"], 7)
        self.assertEqual(levels("JS4472")["Urdu"]["B"], 5.5)
        self.assertEqual(levels("JS6133")["French"]["C2"], 8.5)
        self.assertEqual(levels("JS6133")["Urdu"]["B"], 4)
        self.assertEqual(levels("JS6133")["Korean"]["Grade 4"], 5.5)
        self.assertEqual(levels("JS3240")["Korean"]["Grade 4"], 4)
        for code in ("JS4006", "JS3050", "JS3569"):
            rule = self.rows[code]
            policy = rule.get("entry_apl_policy", rule["apl_policy"])
            self.assertIn("Film and Video Studies", policy)  # B609
            self.assertIn("Film Production", policy)          # B702
        self.assertIn("Film and Transmedia", self.rows["JS3569"]["apl_policy"])
        self.assertNotIn("Film Production", self.rows["JS3240"]["apl_policy"])

    def test_reject_unresolved_source_changes(self):
        with self.assertRaisesRegex(ValueError, "disagree"):
            check_core("JS4903", dict(chi="3", eng="5", math="3", csd="A"), self.details["JS4903"])
        with self.assertRaisesRegex(ValueError, "needs"):
            combine(None, {}, dict(scoring_basis_year=2026, comparison={"median": 1}))
        with self.assertRaisesRegex(ValueError, "Unknown HKU subject"):
            hku_subjects("Unsupported elective")
        with self.assertRaisesRegex(ValueError, "unknown HKU formula"):
            hku_recipe("JS6004", dict(formula="Best 5 Subjects + Special term", weights={}), {})
        with self.assertRaisesRegex(ValueError, "new PolyU"):
            polyu_recipe("JS3000", dict(formula="Any Best 7 Subjects"), {})
        with self.assertRaisesRegex(ValueError, "Applied Learning count"):
            polyu_recipe("JS3000", dict(formula="Any Best 5 Subjects"), {})


if __name__ == "__main__":
    unittest.main()
