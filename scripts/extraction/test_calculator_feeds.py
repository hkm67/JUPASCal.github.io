"""Offline fixtures for year validation and programme-level rule changes."""
import unittest

from stage_calculator_feeds import compare, hku, polyu


def hku_item(formula="Eng + Best 4", year=2027):
    return {
        "programme_code": "6001", "programme_name": "Example",
        "accordionHTML": f"""
        <table class="section-Minimum-Level-Requirement">
          <tr><td>English</td><td>Chinese</td><td>Maths</td><td>CSD</td><td>E1</td><td>E2</td></tr>
          <tr><td>Level 4</td><td>Level 3</td><td>Level 2</td><td>Attained</td><td>3</td><td>3</td></tr>
        </table>
        <table class="section-Specific-Elective-Subject-Requirement"><tr><td>Physics</td></tr></table>
        <table><tr><th>HKDSE Scoring Formula for {year} - {year+1} Entry</th><td>{formula}</td></tr></table>""",
        "field_hkuad_dse_subject_w": """
        <table><tr><th>X 1.5</th><td>Physics / Biology</td></tr></table>
        <table><tr><th>X 2</th><td>Other Subjects</td></tr></table>""",
    }


def hku_payload(*items):
    return {"data": {"programme": {str(i): {"name": item} for i, item in enumerate(items)}}}


def polyu_payload():
    return {
        "year": "2027", "requirements": [{"name": "English Language", "level": "3"}],
        "data": {
            "ADMISSIONS": [{"JUPAS Code": "JS3240", "Scheme / Programme": "Example",
                            "Intake Score": "2026 historical score",
                            "Admission Score Calculation Mechanism": "Best 5 + 6th\xa0bonus"}],
            "JS3240": [{"Subject Name": "Chinese Language", "Subject Weighting": "7"}],
        },
    }


class CalculatorTests(unittest.TestCase):
    def test_hku_tables_and_cross_listing(self):
        rows = hku(hku_payload(hku_item(), hku_item()), 2027)
        self.assertEqual(len(rows), 1)
        row = rows["JS6001"]
        self.assertEqual(row["minimum"]["English"], "Level 4")
        self.assertEqual(row["specific_electives"], "Physics")
        self.assertEqual(row["weights"], {"Physics": 1.5, "Biology": 1.5, "Other Subjects": 2})
        with self.assertRaises(ValueError):
            hku(hku_payload(hku_item(), hku_item("Best 6")), 2027)

    def test_avoid_cosmetic_formula_change(self):
        previous = hku(hku_payload(hku_item("English + Best 4", 2026)), 2026)
        current = hku(hku_payload(hku_item()), 2027)
        self.assertEqual(compare(current, previous, {"JS6001"})["JS6001"]["changes"], [])

    def test_missing_weights_and_changed_formula(self):
        item = hku_item("Best 5 with weighting")
        item["field_hkuad_dse_subject_w"] = None
        previous = hku(hku_payload(hku_item(year=2026)), 2026)
        current = hku(hku_payload(item), 2027)
        row = compare(current, previous, {"JS6001"})["JS6001"]
        self.assertEqual(row["changes"], ["formula", "weights"])
        self.assertTrue(row["review"])
        self.assertEqual(row["previous"]["formula"], "Eng + Best 4")

    def test_polyu_scope_and_bonus(self):
        rows = polyu({"jupas_calculator": polyu_payload()}, 2027)
        row = rows["JS3240"]
        self.assertEqual(row["formula"], "Best 5 + 6th bonus")
        self.assertEqual(row["minimum_scope"], "institution")
        self.assertEqual(row["weights"], {"Chinese Language": 7})
        self.assertNotIn("historical score", str(row))
        with self.assertRaises(ValueError):
            compare(rows, rows, {"JS3099"})

    def test_reject_stale_feeds(self):
        with self.assertRaises(ValueError):
            hku(hku_payload(hku_item(year=2026)), 2027)
        with self.assertRaises(ValueError):
            polyu(polyu_payload(), 2026)


if __name__ == "__main__":
    unittest.main()
