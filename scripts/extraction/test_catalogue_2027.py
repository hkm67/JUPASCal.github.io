"""Check that only verified adapters can calculate a preview score."""
import unittest
from copy import deepcopy

from catalogue_2027 import assemble


class CatalogueTests(unittest.TestCase):
    def setUp(self):
        self.roster, self.details, self.review = {}, {}, {"programmes": {}, "fetched": "snapshot"}
        for code, institution in [("JS1000", "CityUHK"), ("JS4472", "CUHK"), ("JS3923", "PolyU")]:
            item = dict(jupas_code=code, institution=institution, url="link-" + code)
            self.roster[code] = item
            self.details[code] = dict(item, requirements={"programme_core": [{}], "raw_text": "A or B"},
                                      statistics={})
            self.review["programmes"][code] = dict(
                institution=institution, url=item["url"], eligibility_year=2027,
                comparison=None, benchmark_year=None, basis="no history", scoring_basis_year=2027,
                jupas_changes=["new"], review=[], quota_text="Intake", shared_with_group=[],
                revision=None, score_publication="pdf")
        self.review["programmes"]["JS1000"].update(
            comparison={"median": 28}, benchmark_year=2026, basis="recalculated", jupas_changes=[])
        self.city = [dict(jupas_code="JS1000", formula_2027="Best 5", scoring_basis_year=2027,
                          scores_2026={"median": 28})]
        self.cuhk = {"JS4472": {"handbook": {"formula": "Best 5 subjects", "weight": "Physics"}}}
        self.feeds = {"JS3923": dict(institution="PolyU", formula="Best 5", weights={}, changes=["new"])}

    def catalogue(self):
        return assemble(self.roster, self.details, self.review, self.city,
                        {"benchmark_year": 2026}, self.cuhk, self.feeds)

    def test_only_city_can_score(self):
        rows = self.catalogue()["programmes"]
        self.assertEqual([p["scorer"] for p in rows], ["cityu", None, None])
        self.assertEqual(rows[0]["benchmark"]["median"], 28)
        self.assertIsNone(rows[1]["benchmark"])
        self.assertEqual(rows[2]["requirements"], "A or B")

    def test_mismatched_or_missing(self):
        base = deepcopy(self.review)
        for change in (dict(scoring_basis_year=2026), dict(eligibility_year=2026), dict(benchmark_year=2025),
                       dict(comparison={"median": 33}), dict(jupas_changes=["new"])):
            self.review = deepcopy(base)
            self.review["programmes"]["JS1000"].update(change)
            with self.assertRaises(ValueError):
                self.catalogue()
        self.review = base
        self.cuhk.clear()
        with self.assertRaises(ValueError):
            self.catalogue()


if __name__ == "__main__":
    unittest.main()
