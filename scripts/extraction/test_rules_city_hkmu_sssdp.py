"""Offline parser fixtures for the CityUHK, HKMU and SSSDP source adapters."""
from copy import deepcopy
import unittest

from bs4 import BeautifulSoup

from admission_cycle import REFERENCE, read
from collect_hkmu_sssdp import (
    collect, parse_calculator, parse_hsu, parse_thei, parse_uow, table, thei_courses,
)
from rules_city_hkmu_sssdp import REG, city_rules, edb_clusters, exact_languages, minimum
from provider_requirements import thei_weights


class ProviderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.details = read(REFERENCE / "JUPAS/details_2027.json")
        cls.hkmu = read(REFERENCE / "HKMU/calculator.json")
        cls.facts = read(REFERENCE / "SSSDP/programme_facts.json")

    def test_cityu_clusters_match_whole_names(self):
        clusters = edb_clusters()
        self.assertEqual(len(clusters), 52)
        self.assertIn("Fashion Image Design", clusters)
        self.assertNotIn("Image Design", clusters)
        rows = read(REFERENCE / "CityU/CityU_2027_Data.json")
        scale = read(REFERENCE / "CityU/CityU_2027_Scale.json")
        def build(row):
            return city_rules(row, scale, {"comparison": row["scores_2026"], "scoring_basis_year": 2027,
                                            "score_publication": "https://www.jupas.edu.hk/", "basis_source": None})
        rules = {p["jupas_code"]: build(p) for p in rows}
        self.assertEqual(len(rules), 60)
        self.assertEqual(len(rules["JS1040"]["apl_policy"]), 29)
        self.assertIn("Data Application for Business", rules["JS1040"]["apl_policy"])
        self.assertEqual(rules["JS1300"]["apl_policy"], ["Medical Laboratory Science"])
        self.assertEqual(rules["JS1300"]["apl_min_level"], "dist2")
        self.assertEqual(rules["JS1200"]["category_c_policy"], "none")
        with self.assertRaisesRegex(ValueError, "recalculated"):
            city_rules(rows[0], scale, {"comparison": {}, "scoring_basis_year": 2026})
        with self.assertRaisesRegex(ValueError, "language coverage"):
            exact_languages({"Japanese": {"N1": 7}})

    def test_thei_title_matching_and_apl_chinese(self):
        recognised = thei_courses(["Film and Video Studies, Image Design and Pâtisserie and Café Operations",
                                   "Chinese for the Service Industry", "Practical Chinese in Hospitality"])
        self.assertEqual(set(recognised), {"Film and Video Studies", "Image Design", "Pâtisserie and Café Operations"})
        self.assertEqual(REG["category_b_legacy_codes"]["Film and Video Studies"], 609)
        self.assertIn("Film and Video Studies", self.facts["JSSV01"]["apl_policy"])
        self.assertNotIn("Fashion Image Design", thei_courses(["Image Design"]))
        self.assertEqual(thei_courses(["The Essential of Theatre Arts"]), ["The Essentials of Theatre Arts"])
        sample = "Relevant ApL subjects include:\nImage Design\n2. Other criteria\nFilm Production"
        self.assertEqual(parse_thei(sample)["apl_policy"], ["Image Design"])
        for text in ("Unknown course", "Relevant ApL subjects include: Image Design, Invalid Subject",
                     "Relevant ApL subjects include:\nImage Design",
                     "Relevant ApL subjects include: Chinese for the Service Industry"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_thei(text)

    def test_calculator_table_and_cycle_guards(self):
        self.assertEqual(table('var scale={"5":5,};', "scale"), {"5": 5})
        with self.assertRaises(ValueError):
            table("var a={}; var a={};", "a")
        with self.assertRaisesRegex(ValueError, "entry year"):
            collect({}, lambda *_: "2026/27")
        with self.assertRaisesRegex(ValueError, "asset missing"):
            collect({}, lambda *_: "<p>2027/28</p>")
        truncated = "var staticScoreTable={}; var staticProgrammeSubjectWeights={}; var jupasProgramRemark=[];"
        with self.assertRaisesRegex(ValueError, "roster differ"):
            parse_calculator(truncated, "", self.details)
        programmes = self.hkmu["programmes"]
        self.assertEqual(self.hkmu["entry"], 2027)
        self.assertEqual(len(programmes), 50)
        self.assertEqual({c for c, p in programmes.items() if not p["scores_2026"]}, {"JS9210", "JS9019"})
        self.assertEqual(programmes["JSSU75"]["scores_2026"], {"median": 17, "lq": 15})

    def test_hkmu_specific_elective_guard(self):
        for code in ["JSSU40", "JSSU50"]:
            row = deepcopy(self.details[code])
            req = minimum(code, row)
            self.assertIn("CategoryA", req["elect1"]["subjects"])
            self.assertEqual(req["elect2"]["subjects"], ["Any"])
            row["requirements"]["programme_electives"] = [{"subject": "ANY 2 SUBJECTS", "min_level": "2"}]
            with self.assertRaises(ValueError):
                minimum(code, row)

    def test_provider_notes_are_used_even_if_not_in_the_table(self):
        courses = {k: v for k, v in self.details.items() if k.startswith("JSSV")}
        doubled = {k for k, v in courses.items() if thei_weights(k, v, self.facts[k]["weights"])}
        self.assertEqual(doubled, {"JSSV09", "JSSV13", "JSSV14"})
        stale = deepcopy(courses["JSSV14"])
        stale["requirements"]["raw_text"] = stale["requirements"]["raw_text"].replace("2.0", "1.5")
        with self.assertRaises(ValueError):
            thei_weights("JSSV14", stale)
        with self.assertRaises(ValueError):
            thei_weights("JSSV14", courses["JSSV14"], {"Physical Education": 1.5})
        old_science = {s for s in REG["category_a"] if s.startswith(("Integrated Science", "Combined Science:"))}
        subjects = set(minimum("JSST03", self.details["JSST03"])["elect1"]["subjects"])
        self.assertEqual(subjects, old_science | {"Biology", "Chemistry", "Physics", "Health Care Practice"})
        damaged = deepcopy(self.details["JSST03"])
        damaged["requirements"]["raw_text"] = damaged["requirements"]["raw_text"].replace("A165", "")
        with self.assertRaises(ValueError):
            minimum("JSST03", damaged)

    def test_hsu_and_uow_labels(self):
        self.assertEqual(len(self.facts), 19)
        example = "Average DSE score Year JSSW01 Programme Name 15.4 2026"
        self.assertEqual(parse_uow(example, "JSSW01"), {"scores_2026": {"mean": 15.4}})
        for text in [example.replace("2026", "2025"), example.replace("JSSW01", "JSSW02"),
                     example.replace("Average", "Median")]:
            with self.assertRaises(ValueError):
                parse_uow(text, "JSSW01")
        blank = BeautifulSoup("", "html.parser")
        for text in ["Best Six Subjects", "Best Five Subjects with unknown conditions",
                     "Best Five Subjects Subject Weighting Category A electives and M1/M2"]:
            with self.assertRaises(ValueError):
                parse_hsu(blank, text, "JSSH02")
        self.assertEqual(self.facts["JSSV09"]["weights"], {"Physical Education": 2})
        self.assertFalse(self.facts["JSSH02"]["allow_bc"])
        self.assertTrue(self.facts["JSSH03"]["allow_bc"])
