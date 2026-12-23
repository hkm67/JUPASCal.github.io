"""Read HKBU's two annual GER/PER grids and check its live-calculator examples."""
import re

import pdfplumber

from admission_cycle import REFERENCE, ROOT, read
from hkbu_apl_2026 import approved_names, communication_weights
from hkbu_2027_sources import (APL_ARCHIVE, APL_CORE, ARCHIVE, LANGUAGES, PAGE,
                              PAIR_ARCHIVE, PAIR_CORE, PAIR_PROGRAMMES, controls)

REQUIREMENTS = "https://admissions.hkbu.edu.hk/content/dam/ao-assets/document/news/JUPAS_GER_PER.pdf"
FTV = ("https://af.hkbu.edu.hk/content/dam/af-assets/programmes/"
       "bachelor-of-arts-honours-in-film-and-television/"
       "2027%20entry_FTV_List%20of%20Category%20of%20Assessment%20Criteria.pdf")
REG = read(ROOT / "data/raw/subjects.canonical.json")
NAMES = {
    "CHI": "Chinese Language", "ENG": "English Language", "MATH": REG["core"][2],
    "MAT1": REG["math_extended"]["module_1"], "MAT2": REG["math_extended"]["module_2"],
    "CHIS": "Chinese History", "CLIT": "Chinese Literature", "ELIT": "Literature in English",
    "EREL": "Ethics and Religious Studies", "GEOG": "Geography", "HIST": "History",
    "D&AT": "Design and Applied Technology", "I&CT": "Information and Communication Technology",
    "TLFC": "Technology and Living (Fashion, Clothing and Textiles)",
    "TLFS": "Technology and Living (Food Science and Technology)",
    "HMSC": "Health Management and Social Care", "VART": "Visual Arts", "MUSC": "Music",
    "BIO": "Biology", "CHEM": "Chemistry",
}
CALC_CODES = {
    "A010": "CHI", "A020": "ENG", "A030": "MATH", "A031": "MAT1", "A032": "MAT2",
    "A050": "CLIT", "A060": "ELIT", "A070": "CHIS", "A090": "EREL", "A100": "GEOG",
    "A110": "HIST", "A130": "BIO", "A140": "CHEM", "A180": "D&AT", "A190": "HMSC",
    "A200": "I&CT", "A210": "TLFS", "A211": "TLFC", "A220": "MUSC", "A230": "VART",
}


def _weights(cell):
    if cell == "-":
        return {}
    value = " ".join(cell.replace("^", "").split())
    chunks = re.split(r"\(x\s*([\d.]+)\)", value)
    if chunks[-1] or len(chunks) < 3:
        raise ValueError(f"Unknown HKBU weight cell {cell!r}")
    weights = {}
    for group, multiplier in zip(chunks[::2], chunks[1::2]):
        for name in group.strip(" ,").split(", "):
            if name not in NAMES or NAMES[name] in weights:
                raise ValueError(f"Unknown or duplicate HKBU subject {name!r} in {cell!r}")
            weights[NAMES[name]] = float(multiplier)
    return weights


def _allowed(cell):
    symbol = cell.split()[0]
    if symbol not in {"✓", "\uf0fc", "\uf04f"}:
        raise ValueError(f"Unrecognised HKBU category marker {cell!r}")
    return symbol != "\uf04f"


def _grid(path):
    records = {}
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages[1:]:
            for table in page.extract_tables():
                for row in table:
                    code = row[0]
                    if not re.fullmatch(r"JS2\d{3}", code or ""):
                        continue
                    # Programme name cells sometimes split into two columns.
                    # All columns from the core subjects to the right are stable.
                    chi, eng, csd, math, first, second, m12, apl, cat_c, weights = row[-10:]
                    if (chi.rstrip("#"), eng, csd, math) != ("3", "3", "A", "2") or not _allowed(m12):
                        raise ValueError(f"{code}: review HKBU core or M1/M2 requirements")
                    first_text = " ".join(first.split())
                    specific = ["CategoryA"]
                    if first_text == "3 (One elective subject must be Biology or Chemistry)":
                        specific = ["Biology", "Chemistry"]
                    elif first_text == "3 (One elective subject must be Chemistry)":
                        specific = ["Chemistry"]
                    elif (first, second) != ("3", "3"):
                        raise ValueError(f"{code}: review HKBU elective subjects")
                    record = {
                        "first": specific, "weights": _weights(weights), "cat_c": _allowed(cat_c),
                        "apl": "none" if not _allowed(apl) else ("specified" if "(" in apl else "any"),
                    }
                    if records.setdefault(code, record) != record:
                        raise ValueError(f"{code}: inconsistent cross-faculty HKBU rules")
    if len(records) != 22:
        raise ValueError(f"Read {len(records)} HKBU codes in {path}, expected 22")
    return records


def _specified(code, pages):
    if code == "JS2010":
        line = pages[code]["text"].split("one elective subject. ")[1]
        names = line.split(", ")
    elif code == "JS2620":
        raw = pages[code]["text"].split("including: - ")[1]
        names = [re.sub(r" \(former name:.*", "", s).split(" / ")[-1]
                 for s in raw.replace("; and - ", "; - ").split("; - ")]
    elif code == "JS2330":
        # The Academy of Film accepts both active and discontinued offerings,
        # including B736 new for 2027. B702 was renamed.
        with pdfplumber.open(REFERENCE / "HKBU/JS2330_criteria.pdf") as pdf:
            words = pdf.pages[0].extract_words()
        listed = {w["text"] for w in words if re.fullmatch("B[0-9]{3}", w["text"])}
        active = {
            "B668": "Interior and Exhibition Design", "B669": "Computer Game and Animation Design",
            "B676": "Fashion Image Design", "B677": "The Essentials of Theatre Arts",
            "B707": "Digital Comic Design and Production", "B736": "Cultural and Creative Product Design",
            "B702": "Film Production", "B708": "PR and Multimedia Communication",
            "B711": "Digital Media and Radio Production", "B719": "Multimedia Storytelling",
        }
        by_code = {**active, **{f"B{n}": name for name, n in REG["category_b_legacy_codes"].items()}}
        if not active.keys() <= listed or len(listed) != 26 or not listed <= by_code.keys():
            raise ValueError("Review JS2330's Academy of Film ApL criteria")
        names = [by_code[key] for key in sorted(listed)]
    else:
        raise ValueError(f"{code}: verify the HKBU ApL list")
    if not names or any(n not in REG["category_b"] for n in names):
        raise ValueError(f"{code}: update HKBU ApL subject names {names}")
    return names


def _check_calculator(records, checks):
    # The HKBU calculator omits JS2010. The other 21 programmes can be
    # checked against the weighted scores for a synthetic five-subject case.
    if {r["code"] for r in checks} != records.keys() - {"JS2010"}:
        raise ValueError("Review HKBU public calculator and roster coverage")
    for sample in checks:
        code = sample["code"]
        weights = records[code]["weights"]
        scores = {}
        for entry in sample["subjects"]:
            name, grade = entry.split(":")
            scores[name] = 0 if name == "A045" else float(grade) * weights.get(NAMES[CALC_CODES[name]], 1)
        if scores != sample["weighted"] or abs(sum(scores.values()) - sample["total"]) > 1e-8:
            raise ValueError(f"{code}: HKBU calculator contradicts the entry weights")


def _check_apl_pairs(records, names):
    """Recover ApL premiums outside the GER/PER's Category A weight column."""
    archive = read(PAIR_ARCHIVE)
    if (archive["source"] != PAGE or archive["fixed"] != PAIR_CORE or archive["apl_points"] != 4 or
            archive["pair_columns"] != ["first_weighted", "second_weighted", "total"] or
            archive["fixed_override"] != {"JS2410": "A140:4", "JS2420": "A140:4"}):
        raise ValueError("Review HKBU's paired electives")
    if not archive["pairs"].keys() == PAIR_PROGRAMMES == {c for c, p in records.items() if p["apl"] == "any"}:
        raise ValueError("Review HKBU's general ApL acceptance")
    for code, samples in archive["pairs"].items():
        record = records[code]
        weights = record["weights"]
        # Mathematics is intentionally weaker than both ApLs. All four
        # fixed scores are still computed before taking the best five.
        base = [grade * weights.get(name, 1) for name, grade in zip(
            [*REG["core"][:3], "Biology"], [4, 4, 2, 4], strict=True)]
        observed = set()
        for pair, (first, second, total) in samples.items():
            expected = sum(sorted([*base, first, second])[-5:])
            if abs(expected - total) > 1e-8:
                raise ValueError(f"{code} {pair}: HKBU paired result disagrees with Best Five")
            for key, value in zip(pair.split("+"), [first, second], strict=True):
                if key in observed or key not in names or value < 4:
                    raise ValueError(f"{code} {key}: invalid HKBU ApL score")
                observed.add(key)
                if value != 4:
                    weights[names[key]] = value / 4
        if observed != names.keys():
            raise ValueError(f"{code}: incomplete HKBU ApL checks")
        if record["previous"] and weights.keys() & set(REG["category_b"]):
            record["flags"].append(
                "HKBU's 2027 calculator gives extra weight to some Applied Learning subjects. "
                "The 2026 comparison uses the standard conversion where historical course weights are unavailable."
            )
    actual = archive["controls"]
    if {k: set(v) for k, v in actual.items()} != {k: set(v) for k, v in controls().items()}:
        raise ValueError("Review HKBU language and ApL coverage")
    for code, cases in actual.items():
        if (cases[LANGUAGES] is not None) != records[code]["cat_c"]:
            raise ValueError(f"{code}: review HKBU language recognition")


def _check_apl_calculator(records, old_names):
    """Read the JS2310 course list from the calculator while the 2027 PDF is pending.

    Each input contains exactly five scoring subjects. This means the
    second elective has to qualify, and its multiplier is visible directly.
    Four other programme samples cross-check course exclusions and weights.
    """
    data = read(APL_ARCHIVE)
    cases = data["results"]
    if data["fixed"] != APL_CORE or data["apl_points"] != 4 or data["source"] != PAGE:
        raise ValueError("Review the HKBU Applied Learning calculator samples")
    names = {key: REG["category_b_renames"].get(name, name) for key, name in old_names.items()}
    names.update(B736="Cultural and Creative Product Design", B737="Modern Logistics Studies", B738="Cybersecurity")
    if data["courses"].keys() != names.keys() or cases["JS2310"].keys() != names.keys():
        raise ValueError("Incomplete HKBU ApL calculator coverage")
    aliases = {"B650": "Infotainment Production", "B714": "eSports Technology"}
    for key, name in data["courses"].items():
        if name.replace("–", "-").casefold() != aliases.get(key, names[key]).casefold():
            raise ValueError(f"Review HKBU course title {key}: {name}")
    if set(cases) != {"JS2310", "JS2370", "JS2025", "JS2330", "JS2620"}:
        raise ValueError("Check HKBU calculator controls")
    for code, samples in cases.items():
        p = records[code]
        weights = p["weights"]
        base = sum(4 * weights.get(s, 1) for s in [*REG["core"][:3], "Biology"])
        accepted = []
        for key, result in samples.items():
            subject = names[key]
            if code == "JS2620":
                # JUPAS and the programme page list nine. The calculator's
                # automatic entrance check still accepts only three, but its
                # scoring path does count B714 and B713 once entry is met.
                if (result is not None) != (key in {"B590", "B627", "B674"}):
                    raise ValueError(f"{code}/{key}: review the HKBU eligibility discrepancy")
            elif code != "JS2310":
                expected = p["apl"] == "any" or isinstance(p["apl"], list) and subject in p["apl"]
                if (result is not None) != expected or (result and result["weighted"] != 4):
                    raise ValueError(f"{code}/{key}: HKBU admission table and calculator disagree")
            if result is None:
                continue
            points = result["weighted"]
            if points <= 0 or abs(result["total"] - (base + points)) > 1e-8:
                raise ValueError(f"{code}/{key}: review HKBU Applied Learning score")
            accepted.append(subject)
            if points != 4:
                weights[subject] = points / 4
        if code == "JS2310":
            if p["apl"] != "specified" or not accepted:
                raise ValueError("Review the JS2310 ApL requirement")
            p["apl"] = sorted(accepted)
        elif code == "JS2330" and set(accepted) != set(p["apl"]):
            raise ValueError("The Academy of Film course list and calculator disagree")
        elif code == "JS2620":
            if len(p["apl"]) != 9 or {names[k] for k in samples if k != "B720"} != set(p["apl"]):
                raise ValueError("Review JS2620's nine listed Applied Learning subjects")
            p["flags"].append(
                "JUPAS and HKBU's programme page list nine eligible Applied Learning courses. "
                "HKBU's calculator accepts only three for entry. This estimate follows the published list."
            )
    _check_apl_pairs(records, names)


def programmes_2027():
    previous = _grid(ROOT / "Reference(2026)/HKBU/2026-GER-PERs.pdf")
    approved = read(ROOT / "Reference(2026)/HKBU/hkbu_apl.json")
    for code, row in previous.items():
        row["apl"] = approved_names(approved[code]["apl"])
    communication, old_names = communication_weights(approved)
    for code, weights in communication.items():
        previous[code]["weights"].update(weights)
    current = _grid(REFERENCE / "HKBU/GER_PER.pdf")
    pages = read(REFERENCE / "HKBU/official_pages.json")
    reference = read(ARCHIVE)
    _check_calculator(current, reference["calculator_2027"])
    for code, record in current.items():
        record["previous"] = previous.get(code)
        record["reference"] = reference["means_2026"].get(code)
        record["evidence"] = [REQUIREMENTS, PAGE]
        record["flags"] = []
        if code in pages:
            record["evidence"].append(pages[code]["url"])
        if code in {"JS2310", "JS2370"}:
            if not pages[code]["link"].endswith("/comm-apl-2026-entry.pdf"):
                raise ValueError(f"{code}: check the new Communication ApL list")
            record["evidence"].append(pages[code]["link"])
            record["flags"].append(
                "The School of Communication still links to its 2026 ApL list. "
                "This estimate follows HKBU's 2027 entrance table and public calculator."
            )
        elif code == "JS2025":
            record["flags"].append(
                "HKBU's 2027 entrance table and calculator exclude Applied Learning. "
                "JUPAS still mentions a list to be provided."
            )
        elif record["apl"] == "specified":
            record["apl"] = _specified(code, pages)
            if code == "JS2330":
                record["evidence"].append(FTV)
    _check_apl_calculator(current, old_names)
    return current


def rules(code, p, core, review):
    if core != {"chi": "3", "eng": "3", "math": "2", "csd": "A"}:
        raise ValueError(f"{code}: HKBU and JUPAS core requirements differ")
    old = p["previous"]
    if bool(old) != (review["comparison"] is not None):
        raise ValueError(f"{code}: check HKBU benchmark year")
    if old and p["reference"]["mean"] != review["comparison"]["mean"]:
        raise ValueError(f"{code}: HKBU published means differ")
    comparison = old or p
    apl = comparison["apl"]
    record = {
        "min_requirements_2027": {
            **core, "elect1": {"count": 1, "subjects": p["first"], "grade": "3"},
            "elect2": {"count": 1, "subjects": ["Any"], "grade": "3"},
        },
        "subject_weights_2026": comparison["weights"], "subject_weights_2027": p["weights"],
        "apl_policy": apl, "evidence": p["evidence"], "review_flags": p["flags"],
    }
    if apl != p["apl"]:
        record["entry_apl_policy"] = p["apl"]
    # The first elective must be academic. Two recognised ApL results or
    # three languages can still contribute to the best five.
    if p["apl"] != "none" or apl != "none":
        record["apl_max"] = 2
        record["apl_eligibility_max"] = 1
    if p["cat_c"] or comparison["cat_c"]:
        record["category_c_max"] = 3
        record["category_c_eligibility_max"] = 1
    if not comparison["cat_c"]:
        record["category_c_policy"] = "none"
    if comparison["cat_c"] != p["cat_c"]:
        record["entry_category_c_policy"] = None if p["cat_c"] else "none"
    if p["reference"] and (predecessor := p["reference"].get("predecessor")):
        record["predecessor_reference"] = {
            "code": predecessor, "year": 2026, "scores": {"mean": p["reference"]["mean"]}, "source": PAGE,
        }
    return record
