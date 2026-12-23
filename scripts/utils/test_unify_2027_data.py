"""Cross-check the native website payload against the archived public inputs."""
from collections import Counter
from copy import deepcopy
from hashlib import sha1
import unittest

from unify_2027_data import (
    BASELINE, ENTRY, MASTER, OUT, REFERENCE, apply_course_names, canonical_urls, full_detail,
    quotas, read, serialize, statistics, verify_row,
)


class UnifiedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records = read(OUT / f"{MASTER}.json")
        cls.rows = {r["jupas_code"]: r for r in cls.records}
        cls.previous = {r["jupas_code"] for r in read(BASELINE)}
        cls.details = read(REFERENCE / "JUPAS/details_2027.json")
        cls.roster = read(REFERENCE / "JUPAS/roster.json")

    def test_exact_roster_and_bilingual_details(self):
        self.assertEqual(len(self.records), 432)
        self.assertEqual(len(self.rows), len(self.records))
        self.assertEqual(self.rows.keys(), self.roster.keys())
        public = read(OUT / f"programme_details_{ENTRY}.json")
        self.assertEqual(public.keys(), self.rows.keys())
        for code, row in self.rows.items():
            with self.subTest(code=code):
                verify_row(row)
                self.assertEqual(row["is_new"], code not in self.previous)
                self.assertEqual(public[code], full_detail(self.details[code]))
                for key in ("institution", "name_zh", "name_en"):
                    self.assertEqual(row[key], self.roster[code][key])
        payload = serialize(self.records)
        self.assertEqual(payload, (OUT / f"{MASTER}.json").read_bytes())
        self.assertEqual(sha1(payload).hexdigest()[:12], (OUT / f"{MASTER}.version").read_text().strip())

    def test_cycle_and_source_identity(self):
        self.assertEqual(self.previous - self.rows.keys(), {"JS2020", "JS2060", "JS2610", "JS3011", "JS9775"})
        added = self.rows.keys() - self.previous
        self.assertEqual(len(added), 15)
        reused = {code for code in added if any(self.details[code]["statistics"].values())}
        self.assertEqual(reused, {"JS2030", "JS2050", "JS3923", "JS3997"})
        for code in added:
            self.assertEqual(self.rows[code]["offer_statistics"], [])
        for code in self.previous & self.rows.keys():
            row = self.rows[code]
            self.assertEqual(row["offer_statistics"], statistics(code, self.details[code]["statistics"], row["institution"]))
        self.assertEqual(Counter(p["benchmark_year"] for p in self.records), {2026: 414, None: 18})
        self.assertEqual(sum(p.get("score_basis", "").endswith("_2027_recalculated") for p in self.records), 60)
        self.assertEqual(self.rows["JSSU75"]["scores_2026"], {"median": 17, "lq": 15})
        self.assertIn("hkmu.edu.hk", self.rows["JSSU75"]["benchmark_source"])
        self.assertEqual(self.rows["JSSW01"]["scores_2026"], {"mean": 15.4})
        self.assertEqual(self.rows["JSSW02"]["scores_2026"], {"mean": 18})
        for code, original, revised in [("JS8012", 26, 27.5), ("JS8702", 25.6, 26.6)]:
            self.assertEqual(self.rows[code]["original_scores_2026"]["median"], original)
            self.assertEqual(self.rows[code]["scores_2026"]["median"], revised)
            self.assertEqual(self.rows[code]["scoring_basis_year"], 2027)
        for code in ["JS2030", "JS2050"]:
            self.assertEqual(self.rows[code]["predecessor_reference"]["code"], "JS2060")
            self.assertFalse(self.rows[code]["scores_2026"])
        self.assertTrue(self.rows["JSSU66"]["entry_score_differs"])
        self.assertFalse(self.rows["JSSY03"]["scores_2026"])

    def test_shared_quota_is_never_assigned_to_one_programme(self):
        shared = [p for p in self.records if p.get("quota_shared")]
        self.assertEqual(len(shared), 67)
        for row in shared:
            self.assertIsNone(row["quota"])
            for code in row["quota_shared"]["codes"]:
                self.assertEqual(self.rows[code]["quota_shared"], row["quota_shared"])
        self.assertEqual(self.rows["JS4502"]["quota_hint"], "30-50")
        self.assertEqual(self.rows["JS3923"]["quota_hint"], "around 30")
        with self.assertRaisesRegex(ValueError, "Inconsistent shared"):
            quotas("A", {"shared_with_group": ["A", "B"]}, {"A": {"quota": 10}, "B": {"quota": 20}})

    def test_bad_joins_are_rejected(self):
        for change in [
            {"admission_year": 2026}, {"scores_2025": {}}, {"is_new": True},
            {"scoring_basis_year": 2025}, {"benchmark_year": 2024}, {"offer_statistics": []},
            {"scores_2026": {"median": 14, "lq": 15}}, {"scores_2026": {"expected": 7}},
            {"subject_weights_2027": {"Unknown subject": 2}}, {"entry_constraints": [{"type": "unsupported"}]},
            {"apl_policy": ["Unknown subject"]}, {"selection_status": "inferred"}, {"liberal_studies": {}},
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify_row({**self.rows["JS4502"], **change})
        with self.assertRaisesRegex(ValueError, "Band totals differ"):
            statistics("JS0000", {"Offer": {"2026": dict.fromkeys("ABCDE", 1) | {"total": 6}}}, "test")
        self.assertEqual(canonical_urls(["javascript:void(0)", "https:", "https://good.test", "https://good.test"]),
                         ["https://good.test"])

    def test_renamed_courses_preserve_both_inputs(self):
        rule = deepcopy(self.rows["JS1040"])
        rule["subject_weights_2026"] = {"Film Production": 1.5}
        rule["apl_policy"] = ["Film and Transmedia"]
        apply_course_names(rule)
        self.assertEqual(set(rule["apl_policy"]), {"Film and Transmedia", "Film Production"})
        self.assertEqual(rule["subject_weights_2026"]["Film and Transmedia"], 1.5)
        rule["subject_weights_2026"]["Film Production"] = 1.8
        with self.assertRaisesRegex(ValueError, "Conflicting weights"):
            apply_course_names(rule)


if __name__ == "__main__":
    unittest.main()
