"""Offline regressions for the 2027 JUPAS interview and application notices."""
from collections import Counter
from copy import deepcopy
import hashlib
import unittest

from admission_cycle import REFERENCE, read
from collect_selection_2027 import parse_hkmu, parse_polyu, parse_windows
from selection_2027 import BOTH, POST, PRE, build, timing_for_window, validate


class ScheduleTests(unittest.TestCase):
    def test_release_day_and_imprecise_july_are_unlabelled(self):
        self.assertEqual(timing_for_window("13 July 2027"), PRE)
        self.assertEqual(timing_for_window("15 July 2027"), POST)
        for window in ["14 July 2027", "13–15 July 2027", "July", "Early to mid-July 2027",
                       "June/July", "Between May and August", "Mid-July 2027"]:
            with self.subTest(window=window):
                self.assertIsNone(timing_for_window(window))
        with self.assertRaisesRegex(ValueError, "Review"):
            timing_for_window("June 2026")

    def test_hku_merged_cells_and_priority_note(self):
        html = """
        The schedule pertains to the 2027 JUPAS admissions.
        <table>
         <tr><th>Programmes</th><th>Before Release of HKDSE Results</th><th>After Release</th></tr>
         <tr><td>6731 BSW</td><td colspan="2">Mid-June - Late-July</td></tr>
         <tr><td>6755 BBA</td><td><ul><li>January</li><li>June</li></ul></td>
          <td>Selected applicants are ENCOURAGED to attend before the release of results.</td></tr>
         <tr><td>6365</td><td>Stay tuned</td><td>Stay tuned</td></tr>
         <tr><td>6119</td><td>-</td><td>-</td></tr>
        </table>"""
        self.assertEqual(parse_windows("HKU", html), {
            "JS6731": {"date": "Mid-June - Late-July"},
            "JS6755": {"before": "January / June", "priority_before": True},
            "JS6365": {"pending": True},
            "JS6119": {},
        })
        with self.assertRaisesRegex(ValueError, "cycle"):
            parse_windows("HKU", html.replace("2027", "2026"))
        with self.assertRaisesRegex(ValueError, "year"):
            parse_windows("HKU", html.replace("January", "January 2026"))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            parse_windows("HKU", html.replace("6119", "6365"))

    def test_polyu_follows_pager_and_keeps_blank_rows(self):
        pages = {
            "polyu": """programmes in 2027/28
                <div class="views-row"><span class="views-field-title">JS3004</span></div>
                <ul class="pager"><li><a href="?page=1">Show More</a></li></ul>""",
            "polyu1": """programmes in 2027/28
                <div class="views-row"><span class="views-field-title">JS3636</span>
                 <div class="field--field-prog-interview-date">Date of Interview July</div>
                 <div class="field--field-prog-interview-mode">Mode Aptitude Test</div></div>""",
        }
        def fetch(name, url):
            self.assertEqual("?page=1" in url, name == "polyu1")
            return pages[name]

        self.assertEqual(parse_polyu(fetch), {
            "JS3004": {},
            "JS3636": {"date": "July", "mode": "Aptitude Test", "page": 1},
        })
        pages["polyu1"] = pages["polyu1"].replace('JS3636', 'JS3004')
        with self.assertRaisesRegex(ValueError, "duplicate"):
            parse_polyu(fetch)

    def test_hkmu_verifies_the_same_asset_and_all_branches(self):
        script = '''if(p["Admission Interview Code"]=="SU55"){admInterviewText=`- On a selective basis<br><br>- Group interview<br><br>- Will be conducted after the release of HKDSE examination results`}else{admInterviewText="Admission Interview is not required."}'''
        calc = {"sha256": hashlib.sha256(script.encode()).hexdigest(),
                "programmes": {"JSSU55": {"interview_code": "SU55"}, "JS9210": {"interview_code": "General"}}}
        self.assertEqual(parse_hkmu(script, calc), {"SU55": {"mode": "Group interview", "window": "after"}})
        with self.assertRaisesRegex(ValueError, "snapshot"):
            parse_hkmu(script + " ", calc)
        calc["programmes"]["JS9560"] = {"interview_code": "9560"}
        with self.assertRaisesRegex(ValueError, "disagree"):
            parse_hkmu(script, calc)


class SelectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.roster = read(REFERENCE / "JUPAS/roster.json")
        cls.details = read(REFERENCE / "JUPAS/details_2027.json")
        # A legacy record must never determine a pending 2027 schedule.
        stale = {"JS7101": {"non_academic": [{"type": "interview", "when": "June 2026"}]}}
        cls.rows = build(cls.roster, cls.details, {}, stale)

    def items(self, code):
        return {r["type"]: r for r in self.rows[code]["non_academic"]}

    def interview(self, code):
        return self.items(code)["interview"]

    def test_coverage_and_no_cross_year_fallback(self):
        self.assertEqual(len(self.rows), 432)
        self.assertEqual(set(self.rows), set(self.roster))
        for code, row in self.rows.items():
            self.assertEqual(row["selection_sources"][0], self.roster[code]["url"])
            self.assertEqual(len(row["non_academic"]), len(self.items(code)))
            for item in row["non_academic"]:
                if item["type"] == "interview" and item.get("format"):
                    self.assertTrue(item.get("date") or item.get("before") or item.get("after"))
        for code in ["JS7101", "JS6365", "JS3004", "JS2620"]:
            self.assertEqual(self.rows[code]["selection_status"], "unpublished")
            self.assertEqual(self.items(code), {})
        self.assertEqual(self.rows["JS4428"]["selection_status"], "verified")
        self.assertFalse(self.items("JS4428"))

    def test_conflicting_notices_retain_review_status(self):
        self.assertEqual({code for code, row in self.rows.items() if row["selection_status"] == "review"},
                         {"JS4202", "JS4329", "JS6028", "JS9520", "JSSU66", "JSSU67"})
        self.assertIsNone(self.interview("JS4202")["timing"])
        self.assertIn("Band A", self.interview("JS4202")["when"])
        self.assertEqual(self.interview("JS4329")["salience"], "required")
        self.assertEqual(self.items("JS4329")["physical-test"]["salience"], "required")
        self.assertEqual(self.items("JS4329")["written-test"]["salience"], "optional")
        self.assertEqual(self.items("JS6028")["practical-test"]["salience"], "required")
        self.assertIn("Face-to-face", self.interview("JS9520")["format"])
        for code in ("JSSU66", "JSSU67"):
            self.assertIn("written-test", self.items(code))

    def test_evidence_mismatch_stops_build(self):
        details = self.details.copy()
        details["JS1801"] = {**details["JS1801"], "requirements": {"raw_text": ""}}
        with self.assertRaisesRegex(ValueError, "JS1801"):
            build(self.roster, details, {}, {})
        row = deepcopy(self.rows["JS1000"])
        row["non_academic"][0]["when"] = "July 2026"
        with self.assertRaisesRegex(ValueError, "Out-of-cycle"):
            validate("JS1000", row)
        row["non_academic"].append(row["non_academic"][0])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            validate("JS1000", row)

    def test_cityu_tentative_dates_and_supplementary_requirements(self):
        self.assertIsNone(self.interview("JS1120")["timing"])
        self.assertIsNone(self.interview("JS1050")["timing"])
        self.assertEqual(self.interview("JS1205")["timing"], PRE)
        self.assertEqual(self.interview("JS1801")["timing"], POST)
        self.assertIn("Casper", self.items("JS1801")["aptitude-test"]["when"])
        self.assertIn("70 hours", " ".join(self.rows["JS1801"]["selection_notes"]))
        self.assertEqual(self.items("JS1040")["portfolio"]["salience"], "optional")

    def test_hku_eduhk_and_hkbu(self):
        self.assertIsNone(self.interview("JS6731")["timing"])
        self.assertEqual(self.interview("JS6755")["timing"], PRE)
        self.assertNotIn("after", self.interview("JS6755"))
        self.assertEqual(self.interview("JS6456")["timing"], BOTH)
        self.assertEqual(self.interview("JS6456")["after"], "July 21")
        self.assertIn("practical-test", self.items("JS6028"))
        self.assertEqual(set(self.items("JS8010")), {"interview", "written-test", "physical-test"})
        self.assertEqual(set(self.items("JS8686")), {"interview", "portfolio", "practical-test"})
        self.assertIn("Level 4", " ".join(self.rows["JS8686"]["selection_notes"]))
        self.assertEqual(self.interview("JS8507")["before"], "Mid June 2027")
        self.assertEqual(self.interview("JS2030")["timing"], BOTH)
        self.assertEqual(self.interview("JS2660")["timing"], POST)
        self.assertIn("portfolio", self.items("JS2930"))

    def test_polyu_distinguishes_assessment_from_interview(self):
        self.assertEqual(set(self.items("JS3636")), {"aptitude-test"})
        self.assertEqual(self.interview("JS3569")["timing"], POST)
        self.assertEqual(self.items("JS3569")["portfolio"]["timing"], PRE)
        self.assertEqual(self.interview("JS3050")["timing"], BOTH)
        self.assertIsNone(self.interview("JS3000")["timing"])
        self.assertIn("?page=4", self.rows["JS3997"]["selection_sources"][-1])

    def test_cuhk_notices_override_an_unpublished_central_schedule(self):
        for code in ("JS4501", "JS4502", "JS4525", "JS4542", "JS4812"):
            self.assertEqual(self.interview(code)["timing"], BOTH)
        self.assertEqual(self.interview("JS4501")["after"], "27 July 2027")
        self.assertEqual(self.interview("JS4601")["timing"], BOTH)
        self.assertEqual(self.interview("JS4719")["timing"], PRE)
        self.assertTrue(self.interview("JS4719")["scored"])
        self.assertEqual(self.interview("JS4725")["timing"], POST)
        self.assertIn("Band A", self.interview("JS4416")["when"])
        self.assertIn("8 May 2027", self.items("JS4082")["written-test"]["when"])
        self.assertEqual(self.interview("JS4082")["timing"], PRE)
        self.assertIn("2 May", " ".join(self.rows["JS4812"]["selection_notes"]))
        self.assertEqual(self.interview("JS4874")["salience"], "required")

    def test_hkust_compulsory_interviews_and_no_overlapping_window_assumption(self):
        interviews = {k: self.interview(k) for k in self.rows
                      if k.startswith("JS5") and "interview" in self.items(k)}
        self.assertEqual(set(interviews), {"JS5101", "JS5118", "JS5313", "JS5331", "JS5332",
                                           "JS5711", "JS5712", "JS5814", "JS5822", "JS5901"})
        self.assertEqual(Counter(r["salience"] for r in interviews.values()), {"required": 10})
        self.assertEqual(self.interview("JS5313")["timing"], POST)
        self.assertIsNone(self.interview("JS5331")["timing"])
        self.assertIn("26 May", " ".join(self.rows["JS5712"]["selection_notes"]))

    def test_hkust_business_activities_are_distinct_from_interview_dates(self):
        faq = "https://bmundergrad.hkust.edu.hk/admissions/faqs/jupas"
        for code in ("JS5300", "JS5311", "JS5312", "JS5314", "JS5315", "JS5316", "JS5317", "JS5318"):
            with self.subTest(code=code):
                row = self.rows[code]
                self.assertEqual(row["selection_status"], "verified")
                self.assertIn(faq, row["selection_sources"])
                self.assertNotIn("interview", self.items(code))
                self.assertIn("final Band A", " ".join(row["selection_notes"]))
                self.assertRegex(self.details[code]["short_description"],
                                 r"engagement activities organized by HKUST Business School in May[-–]June? 2027")
        for code in ("JS5313", "JS5331", "JS5332", "JS5814", "JS5822"):
            with self.subTest(code=code):
                self.assertIn(faq, self.rows[code]["selection_sources"])
                self.assertTrue(self.interview(code)["scored"])
                self.assertEqual(self.interview(code)["salience"], "required")
        self.assertNotIn(faq, self.rows["JS5811"]["selection_sources"])

    def test_hkmu_and_individual_sssdp_providers(self):
        self.assertEqual(self.interview("JS9530")["timing"], POST)
        self.assertFalse(self.items("JS9210"))
        self.assertEqual(self.rows["JSSU66"]["selection_status"], "review")
        self.assertIsNone(self.interview("JSSU40")["timing"])
        self.assertIn("written-test", self.items("JSSU40"))
        self.assertEqual(self.interview("JSSA02")["timing"], POST)
        self.assertEqual(self.interview("JSST08")["timing"], POST)
        self.assertIsNone(self.interview("JSSC02")["timing"])
        self.assertIn("portfolio", self.items("JSSH06"))
        self.assertIn("portfolio", self.items("JSSV01"))
        self.assertNotIn("portfolio", self.items("JSSV05"))
        self.assertFalse(self.items("JSSW01"))
        self.assertFalse(self.items("JSSY03"))


if __name__ == "__main__":
    unittest.main()
