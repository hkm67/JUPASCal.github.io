"""HKBU's 2026 Applied Learning course names and published Communication weights."""
import json
import re
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
REG = json.loads((ROOT / "data/raw/subjects.canonical.json").read_text(encoding="utf-8"))


def approved_names(raw):
    if raw in ("none", "any"):
        return raw
    canonical = {s.casefold(): s for s in REG["category_b"]}
    result = []
    for course in raw:
        name = re.sub(r" \(former name:.*", "", course).split("/")[-1].strip()
        name = REG["aliases"].get(name, name)
        result.append(canonical[name.casefold()])
    return sorted(set(result))


def communication_weights(approved):
    """Read the actual 2026 score multipliers from the two adjacent columns.

    The old extraction recorded which courses were accepted. The JS2310
    column additionally contains 21 multipliers above one. JS2370 lists every
    ordinary course, in table order, and provides the names for each code.
    """
    path = ROOT / "Reference(2026)/HKBU/apl_sources/comm-apl-2026-entry.pdf"
    codes = []
    values = {"JS2310": {}, "JS2370": {}}
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            for word in page.extract_words():
                text = word["text"]
                if re.fullmatch(r"B\d{3}", text):
                    codes.append(text)
                elif re.fullmatch(r"\d+(?:\.\d+)?", text):
                    x = (word["x0"] + word["x1"]) / 2
                    for code, lo, hi in [("JS2310", 420, 485), ("JS2370", 505, 565)]:
                        if lo < x < hi:
                            if codes[-1] in values[code]:
                                raise ValueError(f"{code}: duplicate ApL weight for {codes[-1]}")
                            values[code][codes[-1]] = float(text)
    # The first five rows are alternative Chinese qualifications.
    names = {key: approved_names([name])[0] for key, name in
             zip(codes[5:], approved["JS2370"]["apl"], strict=True)}
    if len(names) != 101 or any(
        int(key[1:]) != REG["category_b_legacy_codes"].get(name, int(key[1:]))
        for key, name in names.items()
    ):
        raise ValueError("Review HKBU communication course codes")
    weights = {}
    for code, column in values.items():
        if {names[key] for key in column} != set(approved_names(approved[code]["apl"])):
            raise ValueError(f"{code}: the archived ApL list and weight columns differ")
        weights[code] = {names[key]: w for key, w in column.items() if w != 1}
    return weights, names
