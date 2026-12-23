"""Offline checks against the archived 2027 programme pages and HKU sitting rules."""
from collections import Counter
import unittest

from admission_cycle import REFERENCE, read
from liberal_studies_2027 import policy_for
from rules_cuhk_hku_polyu import hku_retake


class LiberalStudiesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        archive = REFERENCE / "JUPAS"
        details = read(archive / "details_2027.json")
        policies, _ = hku_retake(read(archive / "HKU_feed.json"))
        cls.rows = {c: dict(institution=d["institution"], jupas_url=d["url"],
                            jupas_requirements=d["requirements"], entry_retake=policies.get(c))
                    for c, d in details.items()}
        cls.rules = {c: policy_for(c, row) for c, row in cls.rows.items()}

    def test_current_sources_cover_all_programmes(self):
        self.assertEqual(self.rules.keys(), read(REFERENCE / "JUPAS/roster.json").keys())
        for code, rule in self.rules.items():
            with self.subTest(code=code):
                self.assertEqual(rule["min_grade"], "2")
                self.assertTrue(rule["source"].startswith("https://"))
                self.assertFalse(rule.get("score_as_csd") and rule["counts_for_score"])
                if not rule["accepts_for_csd"]:
                    self.assertFalse(rule["counts_for_score"])
                if rule.get("review_required"):
                    self.assertTrue(rule["note"])
        self.assertEqual(Counter(self.rows[c]["institution"] for c, r in self.rules.items()
                                 if r.get("only_if_csd_not_taken")), {"LingnanU": 23, "PolyU": 47})
        self.assertEqual(sum(rule["counts_for_score"] for rule in self.rules.values()), 104)
        self.assertEqual(sum(bool(rule.get("score_as_csd")) for rule in self.rules.values()), 8)
        self.assertEqual(sum(not rule["accepts_for_csd"] for rule in self.rules.values()), 43)

    def test_scoring_and_entry_are_separate(self):
        for code in ("JS1202", "JS2010", "JS4502", "JS5300", "JS7225", "JS3240", "JSSC02"):
            self.assertTrue(self.rules[code]["accepts_for_csd"])
            self.assertFalse(self.rules[code]["counts_for_score"])
        self.assertTrue(self.rules["JS8008"]["counts_for_score"])
        self.assertTrue(self.rules["JS8507"]["counts_for_score"])
        self.assertIn("once", self.rules["JS8507"]["note"])
        self.assertTrue(self.rules["JSST03"]["score_as_csd"])
        self.assertTrue(self.rules["JSSW01"]["review_required"])
        for code in ("JS9009", "JSSU40", "JSSU50"):
            self.assertTrue(self.rules[code]["counts_for_score"])
            self.assertEqual(self.rules[code]["source"], read(REFERENCE / "HKMU/calculator.json")["source"])
        self.assertTrue(self.rules["JSSV01"]["counts_for_score"])

    def test_hku_sitting_window_overrides_the_public_score_form(self):
        self.assertEqual(sum(r["counts_for_score"] for c, r in self.rules.items() if c.startswith("JS6")), 17)
        self.assertTrue(self.rules["JS6004"]["counts_for_score"])
        self.assertTrue(self.rules["JS6042"]["review_required"])
        self.assertTrue(self.rules["JS6042"]["counts_for_score"])
        self.assertFalse(self.rules["JS6626"]["accepts_for_csd"])
        self.assertFalse(self.rules["JS6133"]["accepts_for_csd"])
        self.assertTrue(self.rules["JS6133"]["review_required"])
        self.assertFalse(self.rules["JS6456"]["counts_for_score"])
        self.assertIn("2025", self.rules["JS6456"]["note"])
        self.assertFalse(self.rules["JS6406"]["accepts_for_csd"])
        self.assertIn("2026", self.rules["JS6406"]["note"])

    def test_sources_must_be_reviewed_on_change(self):
        with self.assertRaisesRegex(ValueError, "sitting policy"):
            policy_for("JS6004", {**self.rows["JS6004"], "entry_retake": {"consideration": "New rule"}})
        with self.assertRaisesRegex(ValueError, "JUPAS"):
            policy_for("JS6626", self.rows["JS6004"])
        with self.assertRaisesRegex(ValueError, "JUPAS"):
            policy_for("JS9009", {**self.rows["JS9009"], "jupas_requirements": {"raw_text": ""}})
        diploma = self.rows["JS8507"]
        reversed_rule = diploma["jupas_requirements"]["raw_text"].replace("will be included", "will not be included")
        with self.assertRaisesRegex(ValueError, "JUPAS"):
            policy_for("JS8507", {**diploma, "jupas_requirements": {"raw_text": reversed_rule}})


if __name__ == "__main__":
    unittest.main()
