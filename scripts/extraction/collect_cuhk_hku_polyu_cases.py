"""Capture public score-calculator examples with synthetic grades, on demand.

Run only to refresh the browser evidence. The ordinary offline audit uses the
checked-in results. Candidate copies go to build/calculator-cases for review.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import math
from random import Random
import re

import requests
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

from admission_cycle import REFERENCE, ROOT, read, write
from rules_cuhk_hku_polyu import (
    CHI, ENG, MATH, CSD, M1, M2, ICT, SCIENCE, TL_FASHION, SUBJECTS, CU_NAMES, CU_CALC,
    HKU_INFO, HKU_MED, POLYU_INFO, apl_name,
)

OUTPUT = ROOT / "build/calculator-cases"
SITES = {"CUHK": (CU_CALC, 2026), "HKU": (HKU_INFO + "/score-calculator", 2027),
         "PolyU": (POLYU_INFO + "score-calculator", 2027)}
LANGUAGES = {s.split(":")[0]: s for s in SUBJECTS["category_c"]}
SEEDS = [20261222, 17, 20261223, 8317, 9923, 38101, 50377, 71011, 99371, 114013,
         271828, 314159, 481516, 8675309, 230917, 991211, 711317, 215773, 91373, 171053]
CU_ELECTIVES = {
    **{v: k for k, v in CU_NAMES.items()}, "Chinese History": "ACHIH", "Chinese Literature": "ACHLT",
    "Ethics and Religious Studies": "AERST", "History": "AHIST", "Literature in English": "AENLT",
    "Music": "AMUSC", "Physical Education": "APHED", TL_FASHION: "ATLCT",
    "Tourism and Hospitality Studies": "ATHST", "Visual Arts": "AVIAR",
}


def seeded_profile(seed):
    # One profile per release seed. Only offer subjects available in all three
    # public forms, avoiding withdrawn Combined Science and Integrated Science.
    rng = Random(seed)
    levels = ["3", "4", "5", "5*", "5**"]
    electives = [s for s in SUBJECTS["category_a"] if s in CU_ELECTIVES]
    selected = rng.sample(electives, rng.choice([2, 3]))
    if rng.choice([True, False]):
        selected.append(rng.choice([M1, M2]))
    return {CSD: "A", **{s: rng.choice(levels) for s in [CHI, ENG, MATH, *selected]}}


def profiles(school):
    rows = []
    for results in ("5 5** 5* 4 5 5* 5**", "4 5 5** 5** 5* 5** 5*",
                    "5** 5** 5** 5** 5** 5** 5**", "4 5 5 5 4 5* 5"):
        grades = dict(zip([CHI, ENG, MATH, *SCIENCE, M1], results.split(), strict=True))
        rows.append({**grades, CSD: "A"})
    rows.extend([
        {CHI: "3", ENG: "4", MATH: "5**", CSD: "A", "Biology": "4", "Chemistry": "5*",
         "Geography": "5**", M2: "5"},
        {CHI: "4", ENG: "5", MATH: "5", CSD: "A", "Chemistry": "4", "Economics": "5**",
         ICT: "5*", M2: "5*"},
        {CHI: "5", ENG: "5**", MATH: "5*", CSD: "A", "Biology": "3", "Chemistry": "4",
         "Geography": "5**", M1: "4"},
        {CHI: "4", ENG: "5", MATH: "5", CSD: "A", "Biology": "4", "Chemistry": "3"},
    ])
    rows.extend([
        {CHI: "3", ENG: "3", MATH: "2", CSD: "A", "Physics": "3", "Economics": "3"},
        {CHI: "3", ENG: "3", MATH: "3", CSD: "A", "Chemistry": "3", ICT: "3", M1: "5"},
        {CHI: "5**", ENG: "5**", MATH: "5**", CSD: "A", "Biology": "5**", "Chemistry": "5*", "Physics": "5*"},
        {CHI: "5*", ENG: "5", MATH: "4", CSD: "A", "Economics": "5**", ICT: "4", "Geography": "5**", M2: "3"},
    ])
    rows.extend(seeded_profile(seed) for seed in SEEDS)
    if school != "CUHK":  # CUHK's public tool only offers Category A inputs.
        rows.append({CHI: "4", ENG: "5", MATH: "5*", CSD: "A", "Biology": "5**", "Physics": "5",
                     M1: "5*", LANGUAGES["Japanese"]: "N1"})
        for language, level in [("French", "A2"), ("German", "C1"), ("Japanese", "N3"),
                                ("Korean", "Grade 4"), ("Spanish", "B1"), ("Urdu", "B++"), ("Urdu", "E")]:
            rows.append({CHI: "4", ENG: "5", MATH: "4", CSD: "A", "Physics": "3", "Chemistry": "3",
                         LANGUAGES[language]: level})
        rows.extend(language_profiles())
    return rows


def language_profiles():
    # Keep the four core subjects and up to four electives. M1 is a module
    # of Mathematics. A full language-only profile tests eligibility as well.
    core = {CHI: "5", ENG: "5", MATH: "5", CSD: "A"}
    science = {**core, "Biology": "4", "Chemistry": "4"}
    pair = {LANGUAGES["French"]: "C2", LANGUAGES["Japanese"]: "N1"}
    three = {**pair, LANGUAGES["German"]: "C2"}
    return [
        {**science, **pair},
        {**core, **pair},
        {**science, **pair, M1: "4"},
        {**science, **pair, LANGUAGES["Japanese"]: "N3"},
        {**science, **pair, LANGUAGES["French"]: "A2"},
        {**core, "Biology": "4", **three},
        {**core, **three, LANGUAGES["Spanish"]: "C2"},
        {**core, **pair, M1: "5**"},
    ]


# Supply grade input to the public form's Alpine component. Keep six slots
# because the view binds to all six, even when some are empty.
CU_FORM = """({code, core, electives}) => {
  const form = Alpine.$data(document.querySelector('[x-data="calculator"]'));
  form.programme = code;
  form.core = core;
  form.electives = Array.from({length: 6}, (_, i) => electives[i] || {subject: '', score: ''});
  form.msg = [];
  form.warning = [];
  form.calc();
  const result = form.fit_subjects.find(s => s.code === code);
  return result ? result.score : form.msg.join(' ');
}"""

# Both sites use the same grade-control class names. Read the result only
# after clearing the preceding total. HKU's Reset retains earlier electives.
FORM = """({code, hku, core, electives, languages, apl, legacy}) => {
  const one = sel => document.querySelector('.jupas-calculator ' + sel);
  const many = sel => [...document.querySelectorAll('.jupas-calculator ' + sel)];
  function set(el, value) {
    const option = [...el.options].find(o => o.value === value || o.textContent.trim() === value);
    if (!option) throw Error(code + ': missing ' + el.className + ' option ' + value);
    el.value = option.value;
    el.dispatchEvent(new Event('change', {bubbles: true}));
  }
  if (!hku) set(document.getElementById('programme-select'), code);
  else {
    one('#jupas-reset-button').click();
    for (const field of many('select.elective-subject,select.elective-subject-level,select.other-language-subject,select.other-language-subject-level')) {
      field.selectedIndex = 0;
    }
  }
  core.forEach((v, i) => set(many('select.core-subject-level')[i], v));
  for (let i = 0; i < electives.length; i++) {
    if (i >= many('select.elective-subject').length) one('#add-elective-subject-button').click();
    const [name, grade] = electives[i];
    set(many('select.elective-subject')[i], name);
    set(many('select.elective-subject-level')[i], grade);
  }
  if (hku) {
    const field = many('select').find(el => [...el.options].some(o => o.value === 'Liberal Studies'));
    set(field, legacy ? 'Liberal Studies' : 'Citizenship & Social Development');
    if (legacy) set(many('select.core-subject-level')[3], legacy);
  }
  for (let i = 0; i < languages.length; i++) {
    if (i >= many('select.other-language-subject').length) one('#add-other-language-button').click();
    const [name, grade] = languages[i];
    set(many('select.other-language-subject')[i], name);
    set(many('select.other-language-subject-level')[i], grade);
  }
  if (apl) {
    set(one('select.applied-learning-subject'), apl[0]);
    set(one('select.applied-learning-subject-level'), apl[1]);
  }
  const total = one(hku ? '.calc-total-score' : '#calc-total-score');
  total.textContent = '';
  one('#jupas-calculate-button').click();
  return total.textContent.trim() ? Number(total.textContent)
         : one('#calculate-messages-wrapper')?.textContent.trim();
}"""


def read_total(page, school, code, grades, apl=None, *, legacy=None):
    if school == "CUHK":
        core = {CU_ELECTIVES[k]: grades[k] for k in (CHI, ENG, MATH)}
        electives = [dict(subject=CU_ELECTIVES[k], score=v) for k, v in grades.items() if k not in SUBJECTS["core"]]
        value = page.evaluate(CU_FORM, dict(code=code, core=core, electives=electives))
    else:
        hku = school == "HKU"
        modules = ({M1: "Mathematics Extended Part (Calculus and Statistics) - Module 1",
                    M2: "Mathematics Extended Part (Algebra and Calculus) - Module 2"} if hku else
                   {M1: "Mathematics (Extended part - Calculus and Statistics)",
                    M2: "Mathematics (Extended part - Algebra and Calculus)"})
        core = [grades[k] for k in ([ENG, CHI, MATH] if hku else [CHI, ENG, MATH])]
        electives = [[modules.get(k, k), v] for k, v in grades.items() if k in SUBJECTS["category_a"] or k in modules]
        languages = []
        for name, subject in LANGUAGES.items():
            if subject in grades:
                level = grades[subject].replace("Grade ", "Level " if hku else "")
                languages.append([name + " Language" if hku else subject, level])
        value = page.evaluate(FORM, dict(code=code, hku=hku, core=core, electives=electives,
                                         languages=languages, apl=apl, legacy=legacy))
    if isinstance(value, (float, int)) and math.isfinite(value) and value > 0:
        return value
    if isinstance(value, str) and any(msg in value for msg in (
        "do not meet the minimum requirement", "Programme Entrance Requirements", "is required", "are required",
        "at least one category A subject to fulfil the University Entrance Requirements",
    )):
        return None  # The site rejected these levels. Never treat that as a score of zero.
    raise ValueError(f"{code} {grades}: no score or recognised minimum-level rejection, got {value!r}")


def prepare(page, school):
    if school == "CUHK":
        page.wait_for_function("""() => window.Alpine && Alpine.$data(
          document.querySelector('[x-data="calculator"]')).json?.subjectMatrix?.length""")
        if "Score Calculator (2026 Entry)" not in page.locator("body").inner_text():
            raise ValueError("CUHK has rolled over. Check the new year before recapturing its scores.")
        return set(page.evaluate("""() => Alpine.$data(document.querySelector('[x-data="calculator"]'))
                                   .json.subjectMatrix.map(p => p.code)"""))
    if school == "HKU":
        page.wait_for_function("""() => Object.keys(
            document.getElementById('hkdse-with-jupas-cal')?.__vue__?.programmeDataOnly || {}).length""")
        if "This calculator is for 2027 JUPAS admissions." not in page.locator("body").inner_text():
            raise ValueError("Review HKU's score calculator year before refreshing its scores.")
        return set(page.evaluate("""() => Object.values(document.getElementById('hkdse-with-jupas-cal')
            .__vue__.programmeDataOnly).map(p => 'JS' + p.programme_code).filter(c => /^JS\\d{4}$/.test(c))"""))
    page.wait_for_function("() => document.getElementById('programme-select')?.options?.length > 1")
    if page.evaluate("() => window.drupalSettings?.jupas_calculator?.year") != "2027":
        raise ValueError("Review PolyU's score calculator year before refreshing its scores.")
    return set(page.locator("#programme-select option").evaluate_all("os => os.map(o => o.value).filter(Boolean)"))


def collect_hkumed():
    # The programme FAQ clarifies an inconsistency in the HKU central feed.
    # Retain the dated policy fields needed for a reproducible offline build.
    response = requests.get(HKU_MED, timeout=45)
    response.raise_for_status()
    text = " ".join(BeautifulSoup(response.content, "html.parser").get_text(" ").split())
    details = re.search(r"2027/28 entry For JS6456 MBBS(.*?)For JS6626 MBBS.*?:(.*?)Interview", text)
    penalty = re.search(r"The score of the latest attempt of the retaken subject.*?a (\d+%) penalty", text)
    if not details or not penalty or not all([
        "2027, 2026 & 2025" in details[1], "latest results for each subject" in details[1],
        "single sitting in 2027" in details[2], "first attempt" in details[2],
        "repeaters will not be considered" in details[2], "Subject to approval" in details[2],
        "views M1/M2 as the same subject" in text,
    ]):
        raise ValueError("Review the current HKUMed admissions FAQ before changing repeat policies")
    write(OUTPUT / "HKU/medicine_retake.json", dict(
        source=HKU_MED, collected=str(date.today()), entry_year=2027,
        JS6456=dict(years=[2025, 2026, 2027], use="latest_per_subject", penalty=penalty[1],
                    modules_count_as_one=True),
        JS6626=dict(years=[2027], use="first_attempt_only", excludes_repeaters=True, subject_to_approval=True),
    ))


def cuhk_boundaries(code):
    if code in ("JS4501", "JS4502"):
        # The central calculator protects the best Bio/Chem from replacement.
        # The Faculty's admissions rules instead use the lowest of all six.
        core = {CHI: "5", ENG: "5", MATH: "5", CSD: "A"}
        return [
            {**core, "Biology": "4", "Economics": "5", M1: "5**"},
            {**core, "Biology": "4", "Economics": "5", M2: "3"},
            {**core, "Biology": "3", "Economics": "5", "History": "5", M2: "5**"},
            {**core, "Chemistry": "3", "Economics": "5", "History": "5", M1: "5**"},
        ]
    if code == "JS4903":
        return [{CHI: "4", ENG: "5", MATH: "5**", CSD: "A", "Chemistry": "5**",
                 "Economics": "5**", "History": "5**", M2: "5**"}]
    if code == "JS4601":
        return [{CHI: "3", ENG: "4", MATH: "5", CSD: "A", "Physics": "3",
                 "Economics": "5**", "Geography": "5*", M2: "4"}]
    return []


def collect(school):
    url, year = SITES[school]
    roster = read(REFERENCE / "JUPAS/roster.json")
    expected = {c for c, r in roster.items() if r["institution"] == school}
    if school == "CUHK":
        expected.remove("JS4472")  # Only in the 2027 handbook.
    rows = profiles(school)
    totals, extra = {}, []
    legacy_grades = {CHI: "5", ENG: "5", MATH: "5", CSD: "A", "Biology": "5", "Chemistry": "5", "Physics": "5", M1: "5"}
    legacy_scores = {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.route("**/*", lambda r: r.abort() if r.request.resource_type in ("image", "media", "font") else r.continue_())
        page.goto(url, wait_until="domcontentloaded", timeout=45000)
        actual = prepare(page, school)
        if expected != actual:
            raise ValueError(f"{school}: calculator coverage changed {expected ^ actual}")
        for code in sorted(expected):
            if school == "HKU":
                page.evaluate("""code => {
                  const view = document.getElementById('hkdse-with-jupas-cal').__vue__;
                  view.currrentProgramme = Object.keys(view.programmeDataOnly)
                    .find(k => 'JS' + view.programmeDataOnly[k].programme_code === code);
                }""", code)
                page.wait_for_function("""code => document.querySelector('.jupas-calculator')?.getAttribute('data') === code
                                       && document.querySelectorAll('.calc-row').length""", arg=code)
            totals[code] = [read_total(page, school, code, g) for g in rows]
            if school == "HKU":
                # A score form can compare grades, but it has no year inputs
                # for checking whether a previous sitting may actually count.
                legacy_scores[code] = {
                    grade or "CSD": read_total(page, school, code, legacy_grades, legacy=grade)
                    for grade in (None, "2", "5**")
                }
            if school == "CUHK":
                for grades in cuhk_boundaries(code):
                    score = read_total(page, school, code, grades)
                    extra.append(dict(code=code, grades=grades, score=score))
            if school == "PolyU":
                options = page.locator("select.applied-learning-subject option").evaluate_all(
                    "os => os.map(o => o.value).filter(Boolean)")
                if options:
                    subject = apl_name(options[0])
                    if not subject:
                        raise ValueError(f"Unknown Applied Learning subject {options[0]}")
                    core = {CHI: "3", ENG: "3", MATH: "3", CSD: "A"}
                    other = {LANGUAGES["Japanese"]: "N1"}
                    for level, electives in [
                        ("II", {"Biology": "3", "Chemistry": "3"}),
                        ("II", other),
                        ("I", {**other, LANGUAGES["French"]: "C2", LANGUAGES["German"]: "C1"}),
                    ]:
                        grade = f"Attained with Distinction ({level})"
                        grades = {**core, **electives, subject: grade}
                        option = (f"{grade} (accepted as Level 4 at HKDSE)" if level == "II" else
                                  f"Attained with Distinction / {grade} (accepted as Level 3 at HKDSE)")
                        score = read_total(page, school, code, grades, [options[0], option])
                        extra.append(dict(code=code, grades=grades, score=score))
        browser.close()
    write(OUTPUT / school / "calculator_cases.json",
          dict(source=url, basis_year=year, collected=str(date.today()), seeds=SEEDS, grades=rows, totals=totals, additional=extra))
    if legacy_scores:
        write(OUTPUT / school / "ls_calculator_cases.json",
              dict(url=url, collected=str(date.today()), grades=legacy_grades, results=legacy_scores))
    print(school, len(totals), "programmes,", len(extra), "additional cases")


if __name__ == "__main__":
    collect_hkumed()
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(collect, SITES))
