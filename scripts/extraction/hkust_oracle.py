"""Produce offline score fixtures using HKUST's own calculator functions.

Only the pinned, archived mathematical strategies run in an offline blank
Chromium page. No site scripts, application data or network calls are needed.
The JSON result maps programme codes to the score for each synthetic profile.
"""
import argparse
from hashlib import sha256
import json
from random import Random

from playwright.sync_api import sync_playwright

from admission_cycle import REFERENCE, ROOT, read
from hkust_js_extract import extract_global_config


SOURCE_SHA = "510bd5ae5eb2c9a72194dde4094af7c1d2c0717cb8eb16dda6cc15aff6b8af7a"
LEGACY_SHA = "23dec8e5d0233193c795cdca5a6483490fa3b4b7a6a45d7549551fa1c7cc8c31"
REG = read(ROOT / "data/raw/subjects.canonical.json")
CHI, ENG, MATH, CSD = REG["core"]
M1, M2 = REG["math_extended"]["module_1"], REG["math_extended"]["module_2"]
FRENCH, GERMAN, JAPANESE, KOREAN, SPANISH, URDU = REG["category_c"]
ICT = "Information and Communication Technology"
DAT = "Design and Applied Technology"
APL = "Health Care Practice"


def profiles(extended=False):
    core = {CHI: "4", ENG: "4", MATH: "4", CSD: "A"}
    base = {**core, "Biology": "4", "Physics": "4"}
    samples = [
        base, {**base, "Chemistry": "2"}, {**base, "Chemistry": "3"},
        {**base, M1: "5**", ICT: "5*"}, {**base, M2: "5", "Chemistry": "5**"},
        {**base, APL: "Attained with Distinction (II)"}, {**base, JAPANESE: "N1"},
        {**base, APL: "Attained with Distinction (I)", KOREAN: "Grade 5"},
        {**base, M1: "5", "Economics": "5**", "Chemistry": "5*"},
        {**core, "Economics": "5**", "History": "5", "Music": "5*", SPANISH: "C2"},
        {**core, "Biology": "4", "History": "4", "Economics": "5**"},
        {**core, "History": "3", URDU: "B+"},
        {**core, DAT: "5**", "Geography": "3", "Economics": "3"},
    ]
    rng = Random(202712)
    extra = ["Chemistry", "Physics", "History", "Economics", ICT, DAT, "Geography"]
    for i in range(48):
        subjects = [CHI, ENG, MATH, "Biology", *rng.sample(extra, 1 + i % 3)]
        grades = {s: rng.choice(["3", "4", "5", "5*", "5**"]) for s in subjects}
        grades[CSD] = "A"
        if i % 2:
            grades[rng.choice([M1, M2])] = rng.choice(["2", "3", "4", "5", "5*", "5**"])
        if i % 3 == 0:
            grades[APL] = rng.choice(["Attained with Distinction (I)", "Attained with Distinction (II)"])
        if i % 4 == 0:
            subject = rng.choice(REG["category_c"])
            options = {JAPANESE: ["N1", "N2", "N3"], KOREAN: ["Grade 6", "Grade 3"],
                       URDU: ["A+", "A++", "B", "C"]}
            grades[subject] = rng.choice(options.get(subject, ["C2", "B2", "B1", "A2"]))
        samples.append(_limit_electives(grades))
    if extended:
        samples.extend(_extended_profiles())
    return samples


def _limit_electives(grades):
    # HKEAA 2027 Examination Regulations §2.8: no more than eight subjects,
    # counting extended Mathematics as part of compulsory Mathematics.
    # Preserve each sampled B/C combination and drop excess Category A draws.
    elective = [s for s in grades if s in REG["category_a"]]
    while len(grades.keys() - {M1, M2}) > 8:
        del grades[elective.pop()]
    return grades


def _extended_profiles():
    """Use current subjects, including low marks, missing prerequisites and ties.

    Keep a separate random stream so a change to a smoke case cannot shift
    all 320 stress cases. HKUST only offers Urdu down to C in its calculator.
    """
    rng = Random(20270901)
    pool = [s for s in REG["category_a"] if s != "Integrated Science" and
            not s.startswith("Combined Science:")]
    academic = ["1", "2", "3", "4", "5", "5*", "5**"]
    language = {
        JAPANESE: ["N1", "N2", "N3"], KOREAN: ["Grade 6", "Grade 5", "Grade 4", "Grade 3"],
        URDU: ["A++", "A+", "A", "B++", "B+", "B", "C"],
    }
    for i in range(320):
        # Supply two to four current electives. The two Technology and Living
        # options are mutually exclusive, as are the two extended maths modules.
        num = rng.randint(2, 4)
        while True:
            subjects = rng.sample(pool, num)
            if sum(s.startswith("Technology and Living") for s in subjects) <= 1:
                break
        levels = academic if i % 3 == 0 else academic[2:]
        grades = {s: rng.choice(levels) for s in [CHI, ENG, MATH, *subjects]}
        grades[CSD] = "A"
        if i % 2:
            grades[rng.choice([M1, M2])] = rng.choice(levels)
        if rng.randrange(3) == 0:
            grades[APL] = rng.choice(["Attained", "Attained with Distinction (I)",
                                       "Attained with Distinction (II)"])
        if rng.randrange(3) == 0:
            subject = rng.choice(REG["category_c"])
            grades[subject] = rng.choice(language.get(subject, ["C2", "C1", "B2", "B1", "A2"]))
        yield _limit_electives(grades)


def _input_rows(grades, scales):
    names = {
        MATH: "Mathematics Compulsory Part",
        M1: "Mathematics Extended Part (Calculus and Statistics) - Module 1",
        M2: "Mathematics Extended Part (Algebra and Calculus) - Module 2",
        APL: "Best Category B Subject Result",
    }
    rows = []
    for subject, level in grades.items():
        if subject == CSD:
            continue
        if subject in REG["core"]:
            category, scale = "Core", "core_subject"
        elif subject == APL:
            category, scale = "Category B", "applied_learning_subject"
        elif subject in REG["category_c"]:
            category = "Category C"
            scale = "other_language_subject_" + subject.partition(":")[0].lower()
            level = level.replace("Grade ", "Level ")
        else:
            category, scale = "Category A", "elective_subject"
        score = next(float(row["value"]) for row in scales[scale] if level in row["level"].split(", "))
        name = subject.partition(":")[0] if category == "Category C" else names.get(subject, subject)
        rows.append(dict(subject=name, category=category,
                         score=score, level=level, row_index=len(rows)))
    return rows


def generate(extended=False, legacy=False):
    archive = ROOT / "Reference(2026)" if legacy else REFERENCE
    raw = (archive / "HKUST/hkust_calculator.js").read_bytes()
    if sha256(raw).hexdigest() != (LEGACY_SHA if legacy else SOURCE_SHA):
        raise ValueError("Review the HKUST source and update its checksum before re-running the oracle")
    source = raw.decode()
    config = extract_global_config(source)
    if int(config["year"]) != (2025 if legacy else 2026):
        raise ValueError("HKUST archive and benchmark year disagree")
    strategies = source[source.index("class t{getMaxResult"):source.index("window.jupasCalculator=function")]
    end = ",eE={oneScienceOrMaths" if legacy else ",eP={oneScienceOrMaths"
    mapping = source[source.index("{CalcMechJS5101"):source.index(end)]
    samples = profiles(extended)
    # HKUST's actual strategy classes write to the calculator's DOM. Supply
    # empty rows and call getMaxResult directly to isolate numerical scoring.
    script = """({config, samples}) => {
      document.body.innerHTML = '<div class="calc-row"></div>'.repeat(16)
      """ + strategies + """
      const strategies = """ + mapping + """
      return Object.fromEntries(config.programmes.map(p => {
        const impl = strategies['CalcMech' + p.jcode]()
        return [p.jcode, samples.map(rows => impl.getMaxResult(rows,config,p).maxResult.total)]
      }))
    }"""
    inputs = [_input_rows(grades, config["scores"]) for grades in samples]
    if legacy:
        # Exercise the legacy calculator's exclusion of attained CSD from
        # the main positions and the number of entries for the bonus.
        for rows in inputs:
            rows.append(dict(subject="Citizenship & Social Development", category="Core",
                             level="attained", score=0, row_index=len(rows)))
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(offline=True)
        totals = page.evaluate(script, {"config": config, "samples": inputs})
        browser.close()
    return {"profiles": samples, "expected": totals}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extended", action="store_true", help="Include 320 additional seeded profiles")
    parser.add_argument("--legacy", action="store_true", help="Use the archived 2026 admissions calculator")
    args = parser.parse_args()
    print(json.dumps(generate(args.extended, args.legacy), allow_nan=False))
