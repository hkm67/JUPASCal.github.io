"""Offline checks against CUHK's archived 2027 handbook."""
import unittest

from stage_cuhk_2027 import discrepancy, handbook_records, weight_key


class HandbookTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = handbook_records()

    def test_roster_and_robotics(self):
        self.assertEqual(len(self.rows), 73)
        row = self.rows["JS4472"]
        self.assertEqual(row["source_page"], 7)
        self.assertEqual(row["requirement"], {
            "CHI": "3", "ENG": "3", "MATH": "4", "CSD": "A",
            "ELECT": [{"subject": "AMTH1,AMTH2,ABIOL,ACHEM,ADATE,AINCT,APHYS", "score": "3"},
                      {"subject": "*", "score": "3"}],
        })
        self.assertEqual(row["formula"], "Best(5)")
        self.assertEqual(weight_key(row["weight"]), weight_key(
            "AMATH:1.75,APHYS:1.75,Best(1,[AMTH1,AMTH2]):1.75,ABIOL:1.25,ACHEM:1.25,ADATE:1.25,AINCT:1.25"))
        self.assertTrue(discrepancy(row, None))

    def test_weight_changes(self):
        self.assertIn("Best(1,[ABIOL,ACHEM,AECON,AGEOG,AINCT,APHYS]):1.5",
                      self.rows["JS4361"]["weight"])
        row = self.rows["JS4898"]
        self.assertEqual(row["weight"], "AENGL:1.3")
        self.assertEqual(discrepancy(row, dict(row, weight="")), ["Calculator weight discrepancy"])

    def test_cross_listing_and_exceptions(self):
        self.assertEqual(self.rows["JS4525"]["requirement"]["ELECT"][0], {"subject": "ACHEM", "score": "3"})
        req = self.rows["JS4725"]["requirement"]
        self.assertEqual(req["ENG"], "3")
        self.assertEqual(req["ELECT"][0], {"subject": "ABIOL,ACHEM", "score": "3"})
        self.assertIn("case-by-case", self.rows["JS4468"]["handbook"]["exception"])
        self.assertIn("maximum of 3", self.rows["JS4601"]["handbook"]["weight"])
        gps = self.rows["JS4502"]["handbook"]
        self.assertIn("Total score > 40", gps["notes_raw"])
        self.assertIn("Total score ≥ 40", gps["notes"])


if __name__ == "__main__":
    unittest.main()
