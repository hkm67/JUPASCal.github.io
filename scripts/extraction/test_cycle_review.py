"""Checks against the archived public collection and deliberate data failures."""
import unittest
from unittest.mock import patch
from types import SimpleNamespace

import pdfplumber
from bs4 import BeautifulSoup

from admission_cycle import BASELINE, read
from collect_jupas_details import statistics
from review_cycle import benchmark, changes, revised_scores, verify_roster
from rollover import ARCHIVE, MANIFEST, SUPPLEMENTS, hashes, verify_institutions


class CycleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.roster = read(ARCHIVE / "roster.json")
        cls.old = {p["jupas_code"]: p for p in read(BASELINE)}
        cls.details = read(ARCHIVE / "details_2027.json")
        cls.sources = read(ARCHIVE / "sources.json")["institutions"]

    def test_archived_coverage(self):
        self.assertEqual(hashes(), read(MANIFEST))
        verify_institutions()
        self.assertTrue(read(SUPPLEMENTS).keys().isdisjoint(read(MANIFEST)))
        verify_roster(self.roster, self.old, self.details, self.sources)
        self.assertEqual(len(self.roster), 432)
        self.assertEqual(len(self.roster.keys() & self.old.keys()), 417)
        self.assertEqual(len(self.old.keys() - self.roster.keys()), 5)

    def test_changed_independent_references_are_named(self):
        altered = read(SUPPLEMENTS)
        del altered["Selection/schedules.json"]
        altered["HKMU/calculator.json"] = "different"
        altered["HKUST/new.pdf"] = "new"
        with patch("rollover.institution_hashes", return_value=altered):
            with self.assertRaisesRegex(ValueError, "HKMU/calculator.json.*HKUST/new.pdf.*Selection/schedules.json"):
                verify_institutions()

    def test_missing_or_inconsistent_details(self):
        missing = self.details.copy()
        del missing["JS1000"]
        with self.assertRaises(ValueError):
            verify_roster(self.roster, self.old, missing, self.sources)
        bad = dict(self.details, JS1000=dict(self.details["JS1000"], institution="CUHK"))
        with self.assertRaises(ValueError):
            verify_roster(self.roster, self.old, bad, self.sources)

    def test_band_tables(self):
        def table(label, year="2026", total="15"):
            header = ["Year", "Band A", "Band B", "Band C", "Band D", "Band E", "Total"]
            stats = [year, "1", "2", "3", "4", "5", total]
            rows = "".join("<tr><td>" + "</td><td>".join(row) + "</td></tr>" for row in [header, stats])
            return f'<p class="section_header">{label} Statistics</p><table class="statistic-table">{rows}</table>'
        app = table("Application")
        data = statistics(BeautifulSoup(app + table("Offer"), "html.parser"), "JS1000")
        self.assertEqual(data["Offer"]["2026"]["E"], 5)
        for bad in ("", app, table("Offer", "2027"), table("Offer", "2025"), table("Offer", total="14")):
            with self.assertRaises(ValueError):
                statistics(BeautifulSoup(app + bad, "html.parser"), "JS1000")

    def test_recalculated_and_missing(self):
        with pdfplumber.open(ARCHIVE / "EdUHK_2026.pdf") as pdf:
            revised = revised_scores(pdf)
        original = {"JS8012": {"lq": 25.0, "median": 26.0}}
        row = benchmark("JS8012", "EdUHK", original, revised)
        self.assertEqual(row["comparison"], {"lq": 26.5, "median": 27.5})
        self.assertEqual(row["published"], original["JS8012"])
        self.assertEqual(revised["JS8702"]["scores"], {"lq": 26.4, "median": 26.6})
        self.assertEqual((row["benchmark_year"], row["scoring_basis_year"]), (2026, 2027))
        with self.assertRaises(ValueError):
            revised_scores(SimpleNamespace(pages=[]))
        score = {"JS1000": {"median": 28.0}}
        self.assertEqual(benchmark("JS1000", "CityUHK", score, {})["scoring_basis_year"], 2027)
        self.assertEqual(benchmark("JS6004", "HKU", {"JS6004": {"median": 32}}, {})["scoring_basis_year"], 2026)
        new = benchmark("JS3923", "PolyU", {"JS3011": {"median": 99}}, {})
        self.assertIsNone(new["comparison"])
        self.assertIsNone(new["benchmark_year"])

    def test_footnotes_are_separate(self):
        def changed(code):
            return changes(self.old[code], self.details[code])
        self.assertIn("programme_core_labels_or_order", changed("JS7101"))
        self.assertNotIn("programme_core", changed("JS7101"))
        self.assertIn("programme_core", changed("JS6298"))
        self.assertIn("programme_electives", changed("JS1201"))


if __name__ == "__main__":
    unittest.main()
