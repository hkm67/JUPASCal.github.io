"""Offline checks for the source review. Run directly from the app root."""
import unittest
from types import SimpleNamespace

from check_2027_feeds import polyu_settings
from check_2027_sources import score_url
from stage_2026_scores import READERS, validate


def pdf_with(rows):
    page = SimpleNamespace(extract_tables=lambda: [rows])
    return SimpleNamespace(pages=[page])


class SourceTests(unittest.TestCase):
    def test_ignore_previous_year(self):
        old = '<a href="/f/page/13821/CUHK_2025.pdf">here</a>'
        new = '<a href="/f/page/13821/CUHK_2026.pdf">here</a>'
        with self.assertRaises(ValueError):
            score_url(f"<article>{old}</article>", "CUHK")
        self.assertEqual(score_url(f"<article>{new}{old}</article>", "CUHK"),
                         "https://www.jupas.edu.hk/f/page/13821/CUHK_2026.pdf")

    def test_polyu_rejects_banner_and_previous_year(self):
        for payload in ('{"faculty":[1,2,3]}', '{"year":2026,"data":{"ADMISSIONS":[1]}}'):
            with self.assertRaises(ValueError):
                polyu_settings('<script type="application/json">{"jupas_calculator":' + payload + '}</script>')

    def test_eduhk_merged_cells_and_revised_scores(self):
        rows = [
            ["JS8688", "", "", None, "", "20", "", "", "20", "", "-", None, None, "", ""],
            ["JS8702", "", "", None, "25.2", None, None, "25.6", None, None, "-", None, None,
             "", "2027 entry Lower Quartile: 26.4 Median: 26.6"],
        ]
        self.assertEqual(dict(READERS["EdUHK"](pdf_with(rows))), {
            "JS8688": {"median": 20, "lq": 20}, "JS8702": {"median": 25.6, "lq": 25.2}})

    def test_hkust_scores_split_across_lines(self):
        rows = [["", "Programme", "75.86", "", "35.28", ""], ["JS5711", "", "", "36", "", ""]]
        self.assertEqual(dict(READERS["HKUST"](pdf_with(rows))), {"JS5711": {"median": 36, "lq": 35.28}})

    def test_missing_extra_invalid_or_conflicting_rows_fail(self):
        valid = ("JS4006", {"median": 25})
        for bad in ([], [valid, ("JS4007", {"mean": 12})], [("JS4006", {"median": None})],
                    [("JS4006", {"lq": 26, "median": 25})], [valid, ("JS4006", {"median": 26})]):
            with self.assertRaises(ValueError):
                validate(bad, {"JS4006"})
        self.assertEqual(validate([valid, valid], {"JS4006"}), dict([valid]))


if __name__ == "__main__":
    unittest.main()
