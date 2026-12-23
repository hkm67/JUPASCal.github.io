"""Assemble CUHK, HKU and PolyU rules from the two admission years.

The benchmark and entry recipes are deliberately independent. For a programme
without a published benchmark both slots use the entry recipe. No 2025 formula
or estimated predecessor score is inherited from the production calculator.
"""
import re
from collections import defaultdict

import pdfplumber
from bs4 import BeautifulSoup

import stage_cuhk_2027 as cuhk
from admission_cycle import REFERENCE, ROOT, STAGE, read
from language_scales import SCALE, conversion_table
from cuhk_apl_extract import extract as extract_apl
from stage_calculator_feeds import ARCHIVE, cell, hku, polyu

CU_BASE = "https://admission.cuhk.edu.hk/"
# CUHK retired the original 2025/05 URL. Use a byte-identical copy of its
# 2026 publication pinned to the commit that added the handbook.
CU_2026 = ("https://raw.githubusercontent.com/JUPASCal/JUPASCal.github.io/"
           "d25d4255a42ffc4909bd0dd13497d17a3697fb58/Reference%282026%29/CUHK/"
           "Useful-Information-for-JUPAS-Applicants-2026.pdf")
CU_2027 = CU_BASE + "wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf"
CU_APL = CU_BASE + "wp-content/uploads/2026/10/ApL-2027.pdf"
CU_RETAKE = CU_BASE + "wp-content/uploads/2026/10/Arrangement-for-more-than-one-sitting-2027.pdf"
CU_CALC = CU_BASE + "application/jupas/programme-specific-requirements-and-score-calculator/"
CU_MED = ("https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/"
          "programme-and-admission/mbchb-and-gps/admissions/faq")
HKU_INFO = "https://admissions.hku.hk/apply/jupas"
HKU_2027 = "https://admissions.hku.hk/sites/default/files/2026-09/HKU-JUPAS-Admissions-Information-2027.pdf"
HKU_API = "https://admissions.hku.hk/api/hkdse/admission_standard"
HKU_MED = "https://hkumed-ugadmissions.hku.hk/ug_programmes/bachelor-of-medicine-and-bachelor-of-surgery/"
POLYU_INFO = "https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-"
POLYU_BONUS = "https://www.polyu.edu.hk/saso/docdrive/jupas/Extra_Bonus_Score_for_Best_6th_Subject_for_2027_28.pdf"
SUBJECTS = read(ROOT / "data/raw/subjects.canonical.json")
CHI, ENG, MATH, CSD = SUBJECTS["core"]
M1, M2 = [SUBJECTS["math_extended"][k] for k in ("module_1", "module_2")]
BAFS = "Business, Accounting and Financial Studies"
ICT = "Information and Communication Technology"
DAT = "Design and Applied Technology"
TL_FOOD = "Technology and Living (Food Science and Technology)"
TL_FASHION = "Technology and Living (Fashion, Clothing and Textiles)"
SCIENCE = ["Biology", "Chemistry", "Physics"]
URDU = next(s for s in SUBJECTS["category_c"] if s.startswith("Urdu:"))
CU_NAMES = {
    "ACHIN": CHI, "AENGL": ENG, "AMATH": MATH, "AMTH1": M1, "AMTH2": M2,
    "ABIOL": "Biology", "ACHEM": "Chemistry", "APHYS": "Physics", "ADATE": DAT,
    "AINCT": ICT, "ABAFS": BAFS, "AECON": "Economics", "AGEOG": "Geography",
    "ATLFS": TL_FOOD, "AHMSC": "Health Management and Social Care",
}


def elective(subjects, grade="3"):
    return dict(count=1, subjects=subjects, grade=grade)


def compulsory(subjects):
    return dict(type="compulsory_subjects", subjects=subjects)


def pool(subjects, count=1):
    return dict(type="compulsory_subject_pool", subjects=subjects, count=count, reserve=True)


def recipe(formula, count, weights, pools, constraints, **policies):
    if count not in (5, 6):
        raise ValueError(f"Unexpected subject count for {formula}")
    return dict(formula=formula, formula_id=f"best{count}", subject_weights=weights,
                best_of_weights=pools, constraints=constraints, **policies)


def combine(previous, entry, review):
    basis = review["scoring_basis_year"]
    if basis == 2026 and (not review["comparison"] or not previous):
        raise ValueError("A 2026 comparison needs both a benchmark and a formula")
    if basis not in (2026, 2027):
        raise ValueError(f"Unexpected basis year {basis}")
    score = previous if basis == 2026 else entry
    result = {"calculation_constraints": score["constraints"], "entry_constraints": entry["constraints"]}
    for year, rules in ((2026, score), (2027, entry)):
        for field in ("formula", "subject_weights", "best_of_weights"):
            result[f"{field}_{year}"] = rules[field]
        result[f"formula_{year}_id"] = rules["formula_id"]
    for key in sorted((score.keys() | entry.keys()) - {"formula", "formula_id", "subject_weights", "best_of_weights", "constraints"}):
        result[key] = score.get(key)
        if score.get(key) != entry.get(key):
            result[f"entry_{key}"] = entry.get(key)
    return result


def apl_name(raw):
    name = raw.replace("ApL (Vocational English)", "Applied Learning (Vocational English)").replace("–", "-")
    name = SUBJECTS["aliases"].get(name, name)
    return next((s for s in SUBJECTS["category_b"] if s.casefold() == name.casefold()), None)


def cuhk_requirements(code, row):
    req, source = row["requirement"], row["handbook"]
    result = {k.lower(): req[k] for k in ("CHI", "ENG", "MATH", "CSD")}
    first, second = [elective(["Any"] if x["subject"] == "*" else
                              [CU_NAMES[k] for k in x["subject"].split(",")], x["score"]) for x in req["ELECT"]]
    category_a_only = "Category A subjects only" in source["notes"]
    # M1/M2 and a language can each fill the unspecified second elective,
    # but cannot replace both of the required electives together.
    if first["subjects"] == ["Any"]:
        first["subjects"] = ["CategoryA"]
    if second["subjects"] == ["Any"]:
        if category_a_only:
            # The handbook includes M1/M2 in Category A and labels this
            # column "2nd Elective or M1/M2". Our CategoryA token alone
            # excludes them. JS4550 also spells this out in its JUPAS note.
            second["subjects"] = ["CategoryA", M1, M2]
        elif code in ("JS4501", "JS4502"):
            second["subjects"] = ["CategoryA", *SUBJECTS["category_c"]]
        elif M1 in first["subjects"]:
            # The mixed science pool may take extended maths only when the
            # other elective is Category A. Keep the science + language route.
            result["alternatives"] = [{**result, "elect1": elective([M1, M2], first["grade"]),
                                        "elect2": elective(["CategoryA"], second["grade"])}]
            first["subjects"] = [s for s in first["subjects"] if s not in (M1, M2)]
    if code == "JS4238":
        if req["MATH"] != "5" or "Level 5 is required" not in source["notes"]:
            raise ValueError("Review JS4238's conditional Maths route")
        result["alternatives"] = [{**result, "math": "3", "elect1": elective([M1, M2], "5"),
                                    "elect2": elective(["CategoryA"])}]
    result.update(elect1=first, elect2=second)
    notes = [s for s in (source["notes"], source.get("exception")) if s and s != "--"]
    if notes:
        result["conditional_remarks"] = " ".join(notes)
    return result


def cuhk_recipe(code, row):
    weights, pools, constraints = {}, [], []
    for token in re.split(r",(?=Best\(|A\w+:)", row["weight"]):
        if not token:
            continue
        name, factor = token.split(":")
        match = re.fullmatch(r"Best\(([12]),\[([A-Z0-9,]+)\]\)", name)
        if match:
            pools.append(dict(count=int(match[1]), subjects=[CU_NAMES[x] for x in match[2].split(",")],
                              weight=float(factor)))
        else:
            weights[CU_NAMES[name]] = float(factor)
    terms = row["formula"].split("+")
    final = re.fullmatch(r"Best\(([1-5])\)", terms.pop())
    if not final:
        raise ValueError(f"{code}: unrecognised final CUHK formula term")
    count = int(final[1]) + len(terms)
    required = [CU_NAMES[item] for item in terms if item in CU_NAMES]
    if required:
        constraints.append(compulsory(required))
    for item in terms:
        if item in CU_NAMES:
            continue
        match = re.fullmatch(r"Best\(1,\[([A-Z0-9,]+)\]\)", item)
        if not match:
            raise ValueError(f"{code}: unknown CUHK formula term {item}")
        constraints.append(pool([CU_NAMES[x] for x in match[1].split(",")]))
    if code == "JS4601":
        if "maximum of 3" not in row["handbook"]["weight"]:
            raise ValueError("Review JS4601's weighting cap")
        constraints.append(dict(type="max_weighted_subjects", limit=3, order="weighted_score"))
    if code in ("JS4501", "JS4502"):
        if "does not consider M1/M2" not in row["handbook"]["weight"]:
            raise ValueError(f"{code}: review the medicine M1/M2 rule")
        constraints.append(dict(type="m1m2_half_replacement"))
    full = re.search(r"\(i\.e\. (.+?)\)", row["handbook"]["weight"])
    return recipe(full[1] if full else "Best 5 subjects", count, weights, pools, constraints)


def cuhk_history():
    # Parse the 2026 publication independently. The live calculator was still
    # labelled 2026 in December and will be replaced during the next refresh.
    records = {}
    for code, page, fields in cuhk.extract_rows(ARCHIVE / "CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf"):
        row = dict(source_page=page, handbook=fields, formula=cuhk.formula(fields),
                   weight=cuhk.weights(fields["weight"]), requirement=cuhk.requirements(fields))
        if code in records and cuhk.discrepancy(row, records[code]):
            raise ValueError(f"Conflicting 2026 CUHK handbook listings for {code}")
        records[code] = row
    return records


def cuhk_penalties():
    # The embedded tick font has a different baseline by about one row.
    # Pair codes and ticks in reading order, then use the two column positions.
    with pdfplumber.open(REFERENCE / "CUHK/Arrangement-for-more-than-one-sitting-2027.pdf") as pdf:
        page = pdf.pages[0]
        codes = [w["text"] for w in page.extract_words() if re.fullmatch(r"JS\d{4}", w["text"])]
        ticks = sorted((w for w in page.chars if w["text"] == "\uf0fc"), key=lambda w: w["top"])
    penalties = {}
    for code, tick in zip(codes, ticks, strict=True):
        if not (390 < tick["x0"] < 410 or 480 < tick["x0"] < 500):
            raise ValueError(f"{code}: review the CUHK penalty column")
        penalties[code] = "5% or less" if tick["x0"] < 443 else "6% to 10%"
    if len(penalties) != 17:
        raise ValueError("Review the CUHK retake table before changing its programme count")
    return penalties


def cuhk_programmes(review, stage):
    current = cuhk.handbook_records()
    old = cuhk_history()
    feed = {item["code"]: item for item in read(stage / "CUHK_feed.json")}
    if not any(feed.keys() == handbook.keys() and all(not cuhk.discrepancy(row, feed[c])
                                                     for c, row in handbook.items())
               for handbook in (old, current)):
        raise ValueError("CUHK calculator does not match either handbook. Review changes before import.")
    apl, ambiguous, _ = extract_apl(REFERENCE / "CUHK/ApL-2027.pdf")
    if ambiguous or set(apl) != {c for c, row in current.items() if "†" in row["handbook"]["name"]}:
        raise ValueError("CUHK handbook and ApL programme lists disagree")
    penalties = cuhk_penalties()
    historical_penalties = read(ROOT / "data/raw/retake_2026.json")["cuhk"]["programmes"]
    if penalties != historical_penalties:
        raise ValueError("Review new CUHK retake bands separately from the archived ones")
    results = {}
    for code, row in current.items():
        rules = combine(cuhk_recipe(code, old[code]) if code in old else None,
                        cuhk_recipe(code, row), review[code])
        flags = ["CUHK may award bonuses for extra electives up to the seventh subject. "
                 "Its public calculator omits these bonuses and CUHK does not publish the amounts.",
                 "This estimate uses at most one Other Language. CUHK identifies one language for the second "
                 "elective but does not confirm whether extra languages can also contribute points."]
        sources = [f"{CU_2027}#page={row['source_page']}", CU_CALC, CU_BASE + "application/jupas/faq/"]
        if code in old:
            sources.append(f"{CU_2026}#page={old[code]['source_page']}")
        if code in ("JS4501", "JS4502"):
            sources.append(CU_MED)
            flags.append("M1/M2 cannot fill an elective requirement. With five graded subjects we add half the "
                         "module score, as in CUHK’s calculator. The faculty FAQ also mentions a higher grade "
                         "condition. Confirm with the faculty if the module does not exceed your weakest grade. "
                         "With six subjects we average the weakest score with a higher module score.")
        if code == "JS4502":
            rules["extra_eligibility"] = dict(min_total=40, min_top_grade_count=4, top_grade="5**")
        if code == "JS4472":
            flags.append("CUHK lists Robotics as a new programme on page 7 of its 2027 handbook.")
        if code == "JS4468":
            flags.append("CUHK may consider a Mathematics level 4 exceptionally on a case-by-case basis.")
        if code in penalties:
            sources.append(CU_RETAKE)
            rules["retake"] = dict(scope="admission_score", penalty=penalties[code], source=CU_RETAKE,
                                   policy_en="Best result per subject from the three most recent attempts.")
        if code in apl:
            sources.append(CU_APL)
            raw = apl[code]["apl"]
            if raw == "ALL":
                policy = "any"
            else:
                policy = sorted({name for x in raw if (name := apl_name(x))})
                unsupported = sorted(x for x in raw if not apl_name(x))
                if unsupported:
                    rules["unmapped_apl"] = unsupported
            rules.update(apl_policy=policy or "none", apl_advisory_only=True, apl_min_level="dist1")
        if "Category A subjects only" in row["handbook"]["notes"]:
            rules["category_c_policy"] = "elective_cat_a_only"
        rules.update(min_requirements_2027=cuhk_requirements(code, row), category_c_max=1,
                     score_conversion_table=conversion_table("CUHK", medicine=code in ("JS4501", "JS4502")),
                     evidence=sources, review_flags=flags)
        results[code] = rules
    return results


def hku_subjects(raw):
    if raw == "Technology and Living":
        return [TL_FOOD, TL_FASHION]
    if raw in SUBJECTS["expansions"]:
        return SUBJECTS["expansions"][raw]
    if raw in SUBJECTS["category_a"] + SUBJECTS["core"]:
        return [raw]
    if raw == "BAFS":
        return [BAFS]
    raise ValueError(f"Unknown HKU subject {raw!r}")


def hku_requirements(code, row):
    minimum = row["minimum"]

    def level(field):
        value = re.fullmatch(r"Level ([2-5])", minimum[field])
        if not value:
            raise ValueError(f"{code}: unrecognised HKU level for {field}")
        return value[1]

    if not minimum["Liberal Studies / Citizenship and Social Development"].endswith("/ Attained"):
        raise ValueError(f"{code}: review HKU CSD requirement")
    req = dict(chi=level(CHI), eng=level(ENG), math=level("Mathematics"), csd="A",
               elect1=elective(["CategoryA"], level("Elective Subject 1")),
               elect2=elective(["Any"], level("Elective Subject 2")))
    if row["specific_electives"]:
        text = re.sub(re.escape(BAFS) + r" \((Accounting|Business Management)\)", "BAFS",
                      row["specific_electives"])
        match = re.fullmatch(r"Level ([3-5]) or above in (?:(one|two) of the following subjects: )?(.+?)\.?", text)
        if not match:
            raise ValueError(f"{code}: review HKU elective description {text!r}")
        names = list(dict.fromkeys(s for part in re.split(r", (?:or )?", match[3]) for s in hku_subjects(part)))
        req["elect1"] = elective(names, match[1])
        if match[2] == "two":
            req["elect2"] = elective(names, match[1])
        elif set(names) == {M1, M2}:
            req["elect2"]["subjects"] = ["CategoryA"]
    if code == "JS6133":
        req["conditional_remarks"] = ("HKU normally requires English level 4. JUPAS notes that English level 3 "
                                      "or results from multiple sittings may receive individual interview review.")
    return req


def hku_retake(payload):
    schools = defaultdict(set)
    policies = {}
    for faculty, programmes in payload["data"]["programme"].items():
        for programme in programmes.values():
            number = programme.get("programme_code") or ""
            if not re.fullmatch(r"\d{4}", number):
                continue
            code = "JS" + number
            schools[code].add(faculty)
            soup = BeautifulSoup(programme["accordionHTML"], "html.parser")
            sitting = cell(soup.select_one(".section-Consideration-of-HKDSE-Combined-Results"))
            note = cell(soup.select_one(".section-Penalty-forHKDSE-Repeaters"))
            if not sitting:
                raise ValueError(f"{code}: missing HKU multiple-sitting policy")
            rule = dict(scope="retake_subject", consideration=sitting, penalty=None, source=HKU_API)
            if note == "HKDSE repeaters will not be considered":
                rule.update(excludes_repeaters=True, policy_en=note)
            elif note == "Penalty will be imposed on subjects which were retaken":
                if code == "JS6456":
                    rule.update(penalty="10%", source=HKU_MED,
                                policy_en="10% deduction on each repeated subject. M1 and M2 count as one subject.")
                else:
                    rule.update(unquantified_penalty=True, policy_en="A per-subject retake penalty applies. "
                                "HKU does not state its size in the published entry rules.")
            elif note:
                raise ValueError(f"{code}: unknown HKU retake policy {note!r}")
            if code in policies and policies[code] != rule:
                raise ValueError(f"{code}: conflicting HKU retake policies")
            policies[code] = rule
    return policies, {k: " / ".join(sorted(v)) for k, v in schools.items()}


def hku_recipe(code, row, retake):
    # Keep the footnotes executable. '#' restricts M1/M2 and Category C to
    # one slot, '%' allows both, and no symbol excludes language scores.
    raw = row["formula"]
    constraints, pools, required, weights = [], [], [], {}
    if "#" in raw:
        constraints.append(dict(type="best_of_math_extended_or_category_c"))
    raw = re.sub(r"\s*[#%^]", "", raw)
    raw = re.sub(r"\s+with [Ww]eighting \d+", "", raw)
    formula = re.sub(r"([67]) th", r"\1th", raw).replace("English", "Eng")
    count = 0
    for part in formula.split(" + "):
        term = re.fullmatch(r"(?:([0-9.]+) x )?(.+)", part)
        factor, name = float(term[1] or 1), term[2]
        bonus = re.fullmatch(r"([67])th Best Subject", name)
        if bonus:
            if count + 1 != int(bonus[1]):
                raise ValueError(f"{code}: misplaced bonus in {formula!r}")
            constraints.append(dict(type=f"bonus_{bonus[1]}th", multiplier=factor))
            continue
        if re.fullmatch(r"Best [2-6] Subjects", name):
            count += int(name[5])
        elif name in ("Eng", "Math", "Chin"):
            subject = {"Eng": ENG, "Chin": CHI, "Math": MATH}[name]
            required.append(subject)
            if factor != 1:
                weights[subject] = factor
            count += 1
        elif name in ("M1 / M2", "Math / M1 / M2", "Best Sci Subject", "Best of Biology or Chemistry"):
            subjects = {"M1 / M2": [M1, M2], "Math / M1 / M2": [MATH, M1, M2],
                        "Best Sci Subject": SCIENCE, "Best of Biology or Chemistry": SCIENCE[:2]}[name]
            constraints.append(pool(subjects))
            if factor != 1:
                pools.append(dict(count=1, subjects=subjects, weight=factor))
            count += 1
        elif name == "Best 2 from Biology / Chemistry / M1 / M2 / Physics":
            constraints.append(pool(SCIENCE + [M1, M2], 2))
            count += 2
        elif name in ("Best Subject", "Best Remaining Subject"):
            count += 1
        else:
            raise ValueError(f"{code}: unknown HKU formula term {part!r}")
    if required:
        constraints.insert(0, compulsory(required))
    extra = row["weights"]
    # HKU's separate tables apply only to the slots annotated 'with Weighting'.
    # Dentistry weights the better Biology/Chemistry once. JS6298 in 2026
    # weights at most two subjects in its science/economics/technology pool.
    if code == "JS6107" or (code == "JS6298" and extra):
        factors = set(extra.values())
        if len(factors) != 1:
            raise ValueError(f"{code}: inconsistent HKU pool weighting")
        subjects = [s for name in extra for s in hku_subjects(name)]
        pools.append(dict(count=1 if code == "JS6107" else 2, subjects=subjects, weight=factors.pop()))
    else:
        if "Other Subjects" in extra:
            # JS6602's calculator also gives Liberal Studies this multiplier.
            for subject in [CHI, ENG, MATH, SUBJECTS["legacy_core"], *SUBJECTS["category_a"], M1, M2]:
                weights.setdefault(subject, extra["Other Subjects"])
        for name, factor in extra.items():
            if name != "Other Subjects":
                for subject in hku_subjects(name):
                    weights[subject] = factor
    # JS6119 and JS6901 reserve one science and apply the same 1.5 factor
    # to additional sciences. Keep the compulsory slot and fixed multipliers
    # without recording an unreachable second multiplier for the first slot.
    pools = [p for p in pools if any(weights.get(s) != p["weight"] for s in p["subjects"])]
    if code == "JS6884":
        constraints.append(dict(type="round_contributions", digits=2))
    policy = {} if "#" in row["formula"] or "%" in row["formula"] else dict(category_c_policy="score_excluded")
    return recipe(formula, count, weights, pools, constraints, retake=retake, **policy)


def hku_programmes(review, stage):
    current = read(stage / "HKU_feed.json")
    previous = read(ARCHIVE / "HKU/hku_raw_api.json")
    old, new = hku(previous, 2026), hku(current, 2027)
    old_policies, _ = hku_retake(previous)
    policies, faculties = hku_retake(current)
    # The detailed 2027/28 faculty instructions and worked example use the
    # latest result. HKU's central feed currently says "Best results".
    faculty = read(REFERENCE / "HKU/medicine_retake.json")
    mbbs, dms = faculty["JS6456"], faculty["JS6626"]
    if (faculty["source"] != HKU_MED or faculty["entry_year"] != 2027
            or mbbs != dict(years=[2025, 2026, 2027], use="latest_per_subject",
                            penalty="10%", modules_count_as_one=True)
            or dms != dict(years=[2027], use="first_attempt_only", excludes_repeaters=True,
                           subject_to_approval=True)
            or policies["JS6456"].get("penalty") != mbbs["penalty"]
            or not policies["JS6626"].get("excludes_repeaters")):
        raise ValueError("Review HKUMed's published sitting restrictions and retake penalties")
    for code in ("JS6456", "JS6626"):
        policies[code]["source"] = faculty["source"]
    current_sitting = policies["JS6456"]["consideration"]
    latest = "Latest results in year 2025, 2026 and 2027"
    if current_sitting not in (latest, "Best results in year 2025, 2026 and 2027"):
        raise ValueError(f"Review HKU's JS6456 sitting window: {current_sitting}")
    policies["JS6456"]["consideration"] = latest
    results = {}
    for code, row in new.items():
        rules = combine(hku_recipe(code, old[code], old_policies[code]) if code in old else None,
                        hku_recipe(code, row, policies[code]), review[code])
        sources = [HKU_INFO, HKU_2027, HKU_API, HKU_INFO + "/score-calculator"]
        flags = []
        if code == "JS6133":
            flags.append("HKU lists English level 4 as the standard. Level 3 is subject to individual consideration.")
        if policies[code].get("unquantified_penalty"):
            flags.append("Retaken subjects attract a deduction. Its size is unpublished and is excluded from this score.")
        if code in ("JS6456", "JS6626"):
            sources.append(HKU_MED)
        if code == "JS6456":
            flags.append("HKUMed uses the latest attempt per subject in 2025–2027, with a 10% retake deduction. "
                         "M1 and M2 count as one subject.")
            if current_sitting != latest:
                flags.append("The HKU feed lists best attempts. This score follows HKUMed’s programme instructions.")
        if policies[code].get("excludes_repeaters"):
            flags.append("Only first-attempt 2027 results are considered. This provision is subject to approval.")
        rules.update(faculty=faculties[code], min_requirements_2027=hku_requirements(code, row),
                     apl_policy="none", category_c_max=1,
                     category_c_eligibility_levels={URDU: {"D": 3, "E": 3}},
                     score_conversion_table=conversion_table("HKU"), evidence=sources, review_flags=flags)
        results[code] = rules
    return results


def polyu_conversion(data):
    scores = data["scores"]
    by_language = {}
    for subject in SUBJECTS["category_c"]:
        key = "other_language_subject_" + subject.lower().replace(" ", "_")
        prefix = "Grade " if subject.startswith("Korean:") else ""
        by_language[subject] = {prefix + x["level"]: float(x["value"]) for x in scores[key]}
    for kind in ("core_subject", "elective_subject"):
        if {x["level"]: float(x["value"]) for x in scores[kind]} != {k: v for k, v in SCALE.items() if v}:
            raise ValueError(f"Review PolyU's {kind} conversion")
    return dict(category_a=SCALE.copy(), category_c_by_language=by_language)


def polyu_requirements(row):
    levels = row["minimum"]
    if levels[CSD] != "Attained":
        raise ValueError("Review the PolyU CSD minimum")
    return dict(chi=levels[CHI], eng=levels[ENG], math=levels["Mathematics"], csd="A",
                elect1=elective(["Any"], levels["1st Elective"]),
                elect2=elective(["Any"], levels["2nd Elective"]))


def polyu_recipe(code, row, data):
    # The 2026 JS3240 recipe requires both language cores. In 2027 every
    # programme selects its highest weighted five without compulsory slots.
    formula = row["formula"]
    constraints = []
    prefix = "Chinese & English Languages + Any Best 3 Subjects"
    if formula.startswith(prefix):
        constraints.append(compulsory([CHI, ENG]))
    elif formula.startswith("Any Best 5 Subjects"):
        prefix = "Any Best 5 Subjects"
    else:
        raise ValueError(f"{code}: review new PolyU selection method {formula}")
    if data.get("label", {}).get("applied_learning_subject_remark") != "At most one ApL subject is allowed":
        raise ValueError(f"{code}: review PolyU's Applied Learning count")
    suffix = formula.removeprefix(prefix)
    if suffix:
        if suffix != " (plus an additional bonus score for the 6th subject with Level 3 or above)":
            raise ValueError(f"{code}: review new PolyU bonus method {suffix}")
        constraints.append(dict(type="bonus_6th", multiplier=0.1, polyu_style=True))
    names = {"Mathematics": MATH, "Mathematics (Extended part - Algebra and Calculus)": M2,
             "Mathematics (Extended part - Calculus and Statistics)": M1}
    weights, apl, legacy = {}, set(), {}
    expected = {CHI, ENG, MATH, *SUBJECTS["category_a"], M1, M2, *SUBJECTS["category_c"]}
    for source in data["data"][code]:
        raw = source["Subject Name"].strip()
        factor = row["weights"][raw]
        if source["Subject Category"].startswith("Category B:"):
            subject = apl_name(raw)
            if not subject:
                legacy[raw] = factor
                continue
            apl.add(subject)
        else:
            subject = names.get(raw, SUBJECTS["aliases"].get(raw, raw))
            if subject not in expected:
                raise ValueError(f"{code}: unmapped PolyU subject {raw}")
        # PolyU reports both streams of BAFS. The UI has one BAFS subject.
        if subject in weights and weights[subject] != factor:
            raise ValueError(f"{code}: distinct weights for {subject}, review subject variants")
        weights[subject] = factor
    if missing := expected - weights.keys():
        raise ValueError(f"{code}: missing PolyU subject weights {missing}")
    return recipe(formula, 5, weights, [], constraints, apl_policy=sorted(apl) or "none",
                  apl_max=1, apl_min_level="dist1", unmapped_apl=sorted(legacy),
                  score_conversion_table=polyu_conversion(data))


def polyu_programmes(review, stage):
    previous = read(ARCHIVE / "PolyU/polyu_drupal_settings.json")
    current = read(stage / "PolyU_feed.json")
    old, new = polyu(previous, 2026), polyu(current, 2027)
    faculties = {p["JUPAS Code"]: p["Faculty / School"] for p in current["data"]["ADMISSIONS"]}
    results = {}
    for code, row in new.items():
        rules = combine(polyu_recipe(code, old[code], previous) if code in old else None,
                        polyu_recipe(code, row, current), review[code])
        sources = [POLYU_INFO + name for name in ("general-entrance-requirements", "admission-selection",
                                                  "score-calculator", "frequently-asked-questions-admission-score-calculation")]
        if any(term["type"] == "bonus_6th" for term in rules["entry_constraints"]):
            sources.append(POLYU_BONUS)
        flags = []
        if (rules.get("entry_unmapped_apl", rules.get("unmapped_apl"))
                and rules.get("entry_apl_policy", rules["apl_policy"]) == "none"):
            flags.append("PolyU accepts a legacy Applied Learning subject outside the calculator's subject list.")
        # Languages may score in all four positions. Nursing programmes
        # require Category A for entry, even when a language raises the score.
        rules.update(min_requirements_2027=polyu_requirements(row), faculty=faculties[code], category_c_max=4,
                     category_c_eligibility_levels={URDU: {"D": 3, "E": 3}},
                     evidence=sources, review_flags=flags)
        results[code] = rules
    return results


def check_core(code, reqs, detail):
    mapping = {"CHINESE LANGUAGE": "chi", "ENGLISH LANGUAGE": "eng",
               "MATHEMATICS COMPULSORY PART": "math", "CITIZENSHIP AND SOCIAL DEVELOPMENT": "csd"}
    source = detail["requirements"]
    found = {value: "A" if item["min_level"] == "Attained" else item["min_level"]
             for item in source["programme_core"] for name, value in mapping.items()
             if item["subject"].startswith(name)}
    if code == "JS6133" and found.get("eng") == "3" and "case-by-case" in source["raw_text"]:
        # This is a discretionary interview exception. Both HKU's 2027 API
        # and the admissions handbook specify level 4 for regular admission.
        found["eng"] = "4"
    if found != {key: reqs[key] for key in mapping.values()}:
        raise ValueError(f"{code}: JUPAS core grades disagree with institution requirements {found}")


def build(roster, details, review, baseline, *, stage=STAGE):
    """Return rule records keyed by JUPAS code, leaving all inputs untouched."""
    expected = {code for code, p in roster.items() if p["institution"] in ("CUHK", "HKU", "PolyU")}
    rules = {}
    for school, parser in (("CUHK", cuhk_programmes), ("HKU", hku_programmes), ("PolyU", polyu_programmes)):
        records = parser(review, stage)
        if not records or records.keys() != {code for code in expected if roster[code]["institution"] == school}:
            raise ValueError(f"{school}: institution rules and JUPAS roster disagree")
        for code, record in records.items():
            check_core(code, record["min_requirements_2027"], details[code])
            if school == "PolyU":
                nursing = "at least two HKDSE elective subjects from Category A" in details[code]["requirements"]["raw_text"]
                if nursing != (code in {"JS3337", "JS3648"}):
                    raise ValueError(f"{code}: review PolyU Category A minimum")
                if nursing:
                    record["category_c_policy"] = "elective_cat_a_only"
                    record["review_flags"].append("Nursing requires 2 Category A electives at Level 3 or above. M1 or M2 can fill one place. Other Languages can raise the score but cannot meet this requirement.")
                    record["evidence"].append(f"https://www.polyu.edu.hk/study/ug/jupas/2027/{code.lower()}")
            if not record.get("faculty") and code in baseline and baseline[code].get("faculty"):
                record["faculty"] = baseline[code]["faculty"]
            rules[code] = record
    return rules
