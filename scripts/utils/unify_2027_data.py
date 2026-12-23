"""Join reviewed 2027 entry rules, verified 2026 references and current admissions facts.

Run after scripts/extraction/rollover.py. This is a separate, reproducible
candidate build. The current-cycle files remain immutable inputs.
"""
import argparse
from collections import Counter
from copy import deepcopy
from hashlib import sha1
import json
import math
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "extraction"))
os.environ.setdefault("JUPAS_OFFLINE", "1")
from admission_cycle import BASELINE, BENCHMARK, ENTRY, REFERENCE, ROOT, STAGE, read, write
from liberal_studies_2027 import policy_for

OUT = ROOT / "data/processed"
MASTER = f"JUPAS_{ENTRY}_Unified_Data"
REG = read(ROOT / "data/raw/subjects.canonical.json")
SUBJECTS = set(REG["core"] + REG["category_a"] + REG["category_c"] + REG["category_b"]
               + list(REG["math_extended"].values()) + [REG["legacy_core"]])
# Course codes 702 and 718 kept their identifiers when EDB retitled them.
RENAMES = tuple(REG["category_b_renames"].items())
SCORES = {"mean", "lq", "uq", "median"}
RULE_KEYS = {"formula_2026", "formula_2026_id", "formula_2027", "formula_2027_id",
             "subject_weights_2026", "subject_weights_2027", "best_of_weights_2026",
             "best_of_weights_2027", "score_conversion_table", "calculation_constraints",
             "entry_constraints", "min_requirements_2027"}
VALID_CONSTRAINTS = {
    "compulsory_subjects", "compulsory_subject_pool", "max_weighted_subjects",
    "bonus_6th", "bonus_7th", "additional_bonus_6th", "hkust_weighted_best",
    "m1m2_half_replacement", "maths_m1m2_as_one", "best_of_math_extended_or_category_c",
    "round_contributions", "max_category_b_c",
}


def check(condition, msg):
    if not condition:
        raise ValueError(msg)


def canonical_urls(urls):
    return list(dict.fromkeys(url for url in urls if url and (parts := urlsplit(url)).netloc
                              and parts.scheme in {"http", "https"}))


def statistics(code, group, institution):
    rows = []
    for kind, years in group.items():
        check(kind in {"Application", "Offer"}, f"Unexpected statistic {code} {kind}")
        for year, counts in years.items():
            check(2012 <= int(year) <= BENCHMARK and sum(counts[k] for k in "ABCDE") == counts["total"],
                  f"Band totals differ for {code}, {year}")
            rows.append({"Year": int(year), "Type": kind, "School": institution, "JUPAS": code,
                         "Total": counts["total"], **{f"Band {b}": counts[b] for b in "ABCDE"}})
    return sorted(rows, key=lambda r: (-r["Year"], r["Type"]))


def quotas(code, info, details):
    group = info["shared_with_group"]
    if not group:
        return {"quota": details[code]["quota"]}
    totals = {details[k]["quota"] for k in group} - {None}
    check(code in group and len(totals) == 1, f"Inconsistent shared quota for {code}")
    # A group total cannot be used as an individual programme's denominator.
    # Preserve per-programme guidance such as 'around 17' and '30-50' separately.
    raw = info["quota_text"]
    specific = re.search(code + r"\s*\[([^]]+)\]", raw) or re.search(r"Intake quota\s+([0-9–-]+)", raw)
    return {"quota": None, "quota_shared": {"total": next(iter(totals)), "codes": group},
            **({"quota_hint": specific[1]} if specific else {})}


def full_detail(detail):
    blocks = []
    for block in detail["description_blocks"]:
        spans = []
        for span in block["spans"]:
            item = {"text": span["text"]}
            href = span.get("href")
            if href and urlsplit(href).scheme in {"https", "http", "mailto", "tel"}:
                item["href"] = href
            spans.append(item)
        blocks.append({"t": block["t"], "spans": spans})
    data = {"blocks": blocks}
    if canonical_urls([detail.get("tuition_url")]):
        data["tuition_url"] = detail["tuition_url"]
    return data


def apply_course_names(rule):
    for key in ("apl_policy", "entry_apl_policy"):
        policy = rule.get(key)
        if isinstance(policy, list):
            for names in RENAMES:
                if set(policy).intersection(names):
                    policy.extend(s for s in names if s not in policy)
            rule[key] = sorted(set(policy))
    for year in (2026, 2027):
        weights = rule[f"subject_weights_{year}"]
        for a, b in RENAMES:
            if a in weights or b in weights:
                check(a not in weights or b not in weights or weights[a] == weights[b],
                      f"Conflicting weights for the same ApL course in {year}: {a} / {b}")
                weights.setdefault(a, weights.get(b))
                weights.setdefault(b, weights[a])
        for pool in rule[f"best_of_weights_{year}"]:
            subs = pool["subjects"]
            for names in RENAMES:
                if set(subs).intersection(names):
                    subs.extend(s for s in names if s not in subs)


def year_changes(rule):
    old, new = rule["subject_weights_2026"], rule["subject_weights_2027"]
    default = rule.get("default_weight", 1)
    next_default = rule.get("entry_default_weight", default)
    items = []
    for subject in sorted(old.keys() | new.keys()):
        a, b = old.get(subject, default), new.get(subject, next_default)
        if a != b:
            items.append({"type": "weighting", "subject": subject, "from": a, "to": b})
    if rule["best_of_weights_2026"] != rule["best_of_weights_2027"]:
        items.append({"type": "pool"})
    weighting = bool(items) or default != next_default
    before, after = rule["calculation_constraints"], rule["entry_constraints"]
    old_id, new_id = rule["formula_2026_id"], rule["formula_2027_id"]
    if old_id != new_id:
        items.append({"type": "formula_count", "from_id": old_id, "to_id": new_id})

    def compulsory(rules):
        return {s for c in rules if c["type"] == "compulsory_subjects" for s in c["subjects"]}

    for subject in sorted(compulsory(after) - compulsory(before)):
        items.append({"type": "compulsory_added", "subject": subject})
    for subject in sorted(compulsory(before) - compulsory(after)):
        items.append({"type": "compulsory_removed", "subject": subject})
    formula = old_id != new_id or before != after or "entry_hkust_formula_steps" in rule
    return {"formula_changed": formula, "weighting_changed": weighting, "items": items}


def verify_row(row):
    code = row["jupas_code"]
    def valid(test, detail):
        check(test, f"{code}: {detail}")

    valid(RULE_KEYS <= row.keys(), RULE_KEYS - row.keys())
    valid(row["admission_year"] == ENTRY, "Unexpected entry year")
    valid(not any(k in row for k in ("scores_2025", "min_requirements_2026", "formula_2025")), "Stale cycle data")
    policy = row["liberal_studies"]
    valid(policy.get("min_grade") == "2" and all(isinstance(policy.get(k), bool)
          for k in ("accepts_for_csd", "counts_for_score")), "Invalid Liberal Studies policy")
    valid(policy.get("source") in row["evidence"], "Missing Liberal Studies source")
    valid(row["evidence"] and row["jupas_url"].startswith("https://www.jupas.edu.hk/"), "Missing evidence")
    valid(row["selection_status"] in {"verified", "unpublished", "review"}, "Unknown interview status")
    for item in row["non_academic"]:
        valid(item.get("timing") in {None, "pre-results", "post-results", "both"}, "Unexpected timing")
    scores = row["scores_2026"]
    valid(set(scores) <= SCORES and all(isinstance(s, (int, float)) and 0 < s < 1000 for s in scores.values()), "Invalid score")
    valid(row["benchmark_year"] == (BENCHMARK if scores else None), "Mismatched reference year")
    valid(not scores or row["benchmark_source"] in row["evidence"], "Missing benchmark source")
    valid(row["scoring_basis_year"] in {BENCHMARK, ENTRY}, "Invalid basis year")
    valid(bool(scores) or row["scoring_basis_year"] == ENTRY, "Missing history needs the entry formula")
    valid(bool(scores) or not row.get("benchmark_source"), "Source without a benchmark")
    valid(not row["entry_score_differs"] or row["scoring_basis_year"] != ENTRY, "Duplicate entry formula")
    stats = row["offer_statistics"]
    valid(not row["is_new"] or not stats, "Reused code has obsolete statistics")
    valid(row["is_new"] or sorted(r["Type"] for r in stats if r["Year"] == BENCHMARK) == ["Application", "Offer"],
          "Missing current application or offer totals")
    if shared := row.get("quota_shared"):
        valid(row["quota"] is None and code in shared["codes"] and shared["total"] > 0, "Invalid shared quota")
    ordered = [scores[k] for k in ("lq", "median", "uq") if k in scores]
    valid(ordered == sorted(ordered), "Check quartile order")
    requirements = row["min_requirements_2027"]
    for req in [requirements, *requirements.get("alternatives", [])]:
        valid(req.get("eng") and req.get("chi") and req.get("csd") in (None, "A"), "Invalid core requirements")
        valid(code == "JS8507" or (req.get("math") and req.get("csd")), "Missing core requirements")
        for key in ["elect1", "elect2"]:
            if not (pool := req.get(key)):
                continue
            valid(pool["count"] >= 1 and pool["subjects"] and pool["grade"], "Invalid elective pool")
            unknown = set(pool["subjects"]) - SUBJECTS - set(REG["tokens"])
            valid(not unknown, f"Unknown electives {unknown}")
    for year in (BENCHMARK, ENTRY):
        valid(row[f"formula_{year}"] and row[f"formula_{year}_id"], "Missing scoring formula")
        weights = row[f"subject_weights_{year}"]
        unknown = weights.keys() - SUBJECTS
        valid(not unknown, f"Unknown weights {unknown}")
        valid(all(math.isfinite(w) and w >= 0 for w in weights.values()), "Invalid weights")
        valid(REG["legacy_core"] not in weights or policy["counts_for_score"], "Liberal Studies weight cannot be used")
        for pool in row[f"best_of_weights_{year}"]:
            valid(pool["count"] >= 1 and pool["subjects"] and pool["weight"] > 0, "Invalid weighting pool")
            unknown = set(pool["subjects"]) - SUBJECTS
            valid(not unknown, f"Unknown weighting pool subjects {unknown}")
    for c in [*row["calculation_constraints"], *row["entry_constraints"]]:
        valid(c["type"] in VALID_CONSTRAINTS, f"Unsupported scoring constraint {c['type']}")
        unknown = set(c.get("subjects", [])) - SUBJECTS
        valid(not unknown, f"Unknown constraint subjects {unknown}")
    for key in ["apl_policy", "entry_apl_policy", "apl_eligibility_policy"]:
        policy = row.get(key)
        if isinstance(policy, list):
            valid(set(policy) <= set(REG["category_b"]), "Unknown ApL subjects")
    for scale in [row["score_conversion_table"], row.get("entry_score_conversion_table") or {}]:
        if not scale:
            continue
        valid(all(k in scale["category_a"] for k in ("2", "3", "4", "5", "5*", "5**")), "Incomplete score scale")


def unify_row(code, item, detail, info, details, rule, selection):
    check(item["jupas_code"] == detail["jupas_code"] == code and
          info["institution"] == item["institution"] == detail["institution"], f"Mismatched row {code}")
    rule = deepcopy(rule)
    check(RULE_KEYS <= rule.keys(), f"{code} missing {RULE_KEYS - rule.keys()}")
    apply_course_names(rule)
    scores = info["comparison"] or {}
    source = info["score_publication"] if scores else None
    basis = info["scoring_basis_year"]
    extra = {}
    if supplemental := rule.pop("supplemental_benchmark", None):
        if supplemental["type"] == "statistic":
            check(scores["admission_score"] == supplemental["scores"]["mean"], code)
        else:
            check(not scores and code == "JSSU75", f"Unexpected replacement of JUPAS score for {code}")
        source, scores, basis = supplemental["url"], supplemental["scores"], BENCHMARK
        extra["benchmark_note"] = supplemental["note"]
    if info["basis"] == "recalculated":
        extra["score_basis"] = ("cityu" if item["institution"] == "CityUHK" else item["institution"].lower()) + "_2027_recalculated"
        # Preserve the published original where the institution lists both.
        if info["revision"]:
            extra["original_scores_2026"] = info["published"]
    changes = year_changes(rule)
    # A change to the years of results accepted, or a repeater exclusion,
    # changes admission advice but cannot by itself change the numeric score.
    def deduction(policy):
        if policy and policy.get("penalty"):
            return policy.get("scope"), policy["penalty"]

    differs = (changes["weighting_changed"] or changes["formula_changed"] or
               ("entry_retake" in rule and deduction(rule["entry_retake"]) != deduction(rule.get("retake"))) or
               any(k.startswith("entry_") and k not in {"entry_constraints", "entry_retake"}
                   and rule[k] != rule.get(k[6:]) for k in rule))
    if changes["items"] or changes["formula_changed"] or changes["weighting_changed"]:
        extra["year_changes"] = changes
    keys = ("programme_websites", "tuition_fee_first_year", "tuition_fee_full_text", "contacts_text", "study_level")
    brief = detail["short_description"] or ""
    is_new = "new" in info["jupas_changes"]
    history = statistics(code, detail["statistics"], item["institution"])
    if is_new and history:
        # JUPAS carries pre-2022 rows under four recycled codes. Retain
        # these in the source snapshot only, never in current offer rates.
        check(history[0]["Year"] < BENCHMARK, f"New code {code} has recent offers. Review its lineage.")
        history = []
    row = {
        **rule, **selection, **extra, **quotas(code, info, details),
        **{k: item[k] for k in ("jupas_code", "name_en", "name_zh", "institution")},
        **{k: detail[k] for k in keys if detail.get(k)},
        "admission_year": ENTRY, "scoring_basis_year": basis, "benchmark_year": BENCHMARK if scores else None,
        "benchmark_source": source, "is_new": is_new,
        "entry_score_differs": bool(differs and basis != ENTRY),
        "scores_2026": scores, "jupas_url": detail["url"], "jupas_requirements": detail["requirements"],
        "short_description": brief[:280].rstrip() + ("…" if len(brief) > 280 else ""),
        "offer_statistics": history,
        "evidence": canonical_urls([detail["url"], source, info.get("basis_source"), *rule.get("evidence", [])]),
    }
    if "programme_websites" in row:
        row["programme_websites"] = canonical_urls(row["programme_websites"])
    row["liberal_studies"] = policy_for(code, row)
    row["evidence"] = canonical_urls([*row["evidence"], row["liberal_studies"]["source"]])
    verify_row(row)
    return row


def inputs():
    return (read(STAGE / "roster.json"), read(STAGE / "details_2027.json"),
            read(STAGE / "review.json")["programmes"], {row["jupas_code"]: row for row in read(BASELINE)})


def build():
    from rollover import verify_institutions
    from rules_city_hkmu_sssdp import build as providers
    from rules_cuhk_hku_polyu import build as central
    from rules_ust_edu_bu_ling import build as other
    from selection_2027 import build as selection

    verify_institutions()
    roster, details, review, baseline = data = inputs()
    check(len(roster) == 432 and roster.keys() == details.keys() == review.keys(), "Check the 2027 roster")
    rules = {}
    for builder in (providers, central, other):
        part = builder(*data)
        check(not rules.keys() & part.keys(), f"Duplicate scoring rules {rules.keys() & part.keys()}")
        rules.update(part)
    appointments = selection(*data)
    check(roster.keys() == rules.keys(), f"Scoring coverage {roster.keys() ^ rules.keys()}")
    check(roster.keys() == appointments.keys(), f"Selection coverage {roster.keys() ^ appointments.keys()}")
    rows = [unify_row(c, roster[c], details[c], review[c], details, rules[c], appointments[c]) for c in sorted(roster)]
    return rows, {code: full_detail(details[code]) for code in sorted(roster)}


def serialize(data):
    return (json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def generate(dest=OUT, check_only=False):
    rows, details = build()
    payload = serialize(rows)
    version = sha1(payload).hexdigest()[:12]
    files = {f"{MASTER}.json": payload, f"{MASTER}.version": (version + "\n").encode(),
             f"programme_details_{ENTRY}.json": serialize(details)}
    for filename, content in files.items():
        path = dest / filename
        if check_only:
            check(path.read_bytes() == content, f"Stale output {filename}")
        else:
            dest.mkdir(parents=True, exist_ok=True)
            temp = path.with_suffix(path.suffix + ".tmp")
            temp.write_bytes(content)
            temp.replace(path)
    stats = {"programmes": len(rows), "version": version,
             "by_institution": Counter(p["institution"] for p in rows),
             "by_selection_status": Counter(p["selection_status"] for p in rows),
             "comparison_formulas": Counter(p["scoring_basis_year"] for p in rows),
             "separate_entry_scores": sum(p["entry_score_differs"] for p in rows),
             "no_benchmarks": [p["jupas_code"] for p in rows if not p["scores_2026"]],
             "shared_intakes": sum(bool(p.get("quota_shared")) for p in rows),
             "review": {p["jupas_code"]: p["review_flags"] for p in rows if p.get("review_flags")}}
    write(STAGE / "unified_report.json", stats)
    print(f"Full 2027 dataset after institution checks includes {len(rows)} programmes, "
          f"{len(rows) - len(stats['no_benchmarks'])} benchmarks, {len(stats['no_benchmarks'])} without "
          f"a comparable score and {stats['separate_entry_scores']} separate entry scores. Version {version}.")
    print("Selection", dict(stats["by_selection_status"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify output without writing processed data")
    generate(check_only=parser.parse_args().check)
