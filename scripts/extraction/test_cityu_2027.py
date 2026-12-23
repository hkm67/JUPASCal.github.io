"""Offline regression checks for CityUHK's 2027 publication."""

import json
import unittest

from cityu_2027 import (
    CHI, DATA, ENG, M1, M2, MATH, PDF, SCALE, SCIENCES, check_requirements,
    constraints, extract, requirements, scale, weights,
)


class CityU2027Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = {r["jupas_code"]: r for r in extract(PDF)}

    def test_reproducible_archive(self):
        self.assertEqual(list(self.rows.values()), json.loads(DATA.read_text()))
        self.assertEqual(len(self.rows), 60)
        self.assertEqual({c for c, r in self.rows.items() if r["scores_2026"] is None}, {"JS1063", "JS1120"})
        for row in self.rows.values():
            self.assertEqual(row["scoring_basis_year"], 2027)
            self.assertLessEqual(set(row["subject_weights_2027"].values()), {1.25, 1.5})
            self.assertIn(row["formula_2027"].lower().split()[0], ("best", "3"))
            if row["scores_2026"]:
                self.assertEqual(row["benchmark_year"], 2026)
                self.assertEqual(row["score_basis"], "cityu_2027_recalculated")
            else:
                self.assertIsNone(row["benchmark_year"])
                self.assertIsNone(row["score_basis"])

    def test_scales(self):
        result = scale(PDF)
        self.assertEqual(result, json.loads(SCALE.read_text()))
        self.assertEqual(result["category_a"]["5**"], 8.5)
        self.assertEqual(result["category_c"]["Korean"]["5"], 5.5)
        self.assertEqual(result["category_c"]["French"]["A2"], 3)
        self.assertEqual(result["category_c"]["Urdu"]["B+"], 5.5)

    def test_shared_cells_and_required_sciences(self):
        for code in ("JS1050", "JS1051", "JS1052", "JS1053"):
            row = self.rows[code]
            self.assertEqual(row["min_requirements_2027"]["elect1"]["subjects"], SCIENCES)
            self.assertEqual(row["calculation_constraints"], [
                {"type": "compulsory_subjects", "subjects": [CHI, ENG, MATH]},
                {"type": "compulsory_subject_pool", "subjects": SCIENCES, "count": 1},
            ])
        self.assertEqual(self.rows["JS1051"]["scores_2026"], {"median": 30.5, "lq": 29.5})

    def test_chemistry_alternative(self):
        regular = self.rows["JS1202"]["min_requirements_2027"]
        alternative, = regular["alternatives"]
        self.assertEqual((regular["math"], alternative["math"]), ("2", "3"))
        self.assertEqual(regular["elect1"]["subjects"], ["Chemistry"])
        self.assertEqual(regular["elect1"], alternative["elect1"])
        self.assertIn("Physics", regular["elect2"]["subjects"])
        self.assertNotIn("Any", regular["elect2"]["subjects"])
        self.assertEqual(alternative["elect2"]["subjects"], ["Any"])

    def test_extended_math(self):
        row = self.rows["JS1200"]
        self.assertEqual(row["subject_weights_2027"][M1], 1.25)
        self.assertEqual(row["subject_weights_2027"][M2], 1.5)
        self.assertEqual(row["min_requirements_2027"]["elect1"], row["min_requirements_2027"]["elect2"])
        self.assertEqual(self.rows["JS1211"]["best_of_weights_2027"],
                         [{"subjects": [MATH, M1, M2], "weight": 1.5, "count": 1}])
        self.assertNotIn(MATH, self.rows["JS1211"]["subject_weights_2027"])

    def test_veterinary(self):
        row = self.rows["JS1801"]
        self.assertEqual(row["min_requirements_2027"]["eng"], "5")
        self.assertEqual(row["calculation_constraints"][0]["subjects"], [ENG, MATH, "Biology", "Chemistry"])
        self.assertFalse(row["elective_policy"]["allow_m1_m2"])
        self.assertEqual(row["subject_weights_2027"], {})

    def test_elective_exceptions(self):
        policies = {code: r["elective_policy"] for code, r in self.rows.items()}
        self.assertEqual({code for code, p in policies.items() if not p["allow_category_c"]},
                         {"JS1200", "JS1201", "JS1217", "JS1300", "JS1801", "JS1805", "JS1806", "JS1807"})
        self.assertEqual(sum(p["apl"] is not None for p in policies.values()), 9)
        self.assertEqual(len(policies["JS1041"]["apl"]["course_clusters"]), 11)
        self.assertEqual(policies["JS1805"]["apl"], {"max_count": 1, "subjects": ["Medical Laboratory Science"],
                                                    "points": {"Distinction II": 4}})
        self.assertEqual(self.rows["JS1043"]["subject_weights_2027"][MATH], 1.25)
        self.assertNotIn(MATH, self.rows["JS1044"]["subject_weights_2027"])

    def test_unexpected_layout_or_values_fail(self):
        with self.assertRaises(ValueError):
            constraints("Best 4 subjects")
        with self.assertRaises(ValueError):
            weights("2.5: English 1: other elective subjects")
        with self.assertRaises(ValueError):
            requirements(["Level 3", "Level 3", "Level 2", "Attained", "Level 3", ""])
        with self.assertRaises(ValueError):
            check_requirements("JS1202", self.rows["JS1202"]["min_requirements_2027"], {"programme_core": []})


if __name__ == "__main__":
    unittest.main()
