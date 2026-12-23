"""Cross-check three university feeds against the staged 2027 JUPAS roster.

Keep the live payloads for inspection. The legacy converters assume 2026 entry
and would combine these responses with the previous cycle's PDFs.
"""
import argparse
import json
import re

from bs4 import BeautifulSoup

from admission_cycle import ENTRY, STAGE, read, write
from jupas_detail_scrap import INSTITUTION_LABEL, fetch, parse_programme

HKU = "https://admissions.hku.hk/api/hkdse/admission_standard"
CUHK = "https://admission.cuhk.edu.hk/wp-content/uploads/data.json"
POLYU = "https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-score-calculator"


def polyu_settings(html):
    soup = BeautifulSoup(html, "html.parser")
    for script in soup.select('script[type="application/json"]'):
        settings = json.loads(script.string).get("jupas_calculator", {})
        if str(settings.get("year")) == str(ENTRY) and settings.get("data", {}).get("ADMISSIONS"):
            return settings
    raise ValueError(f"PolyU: {ENTRY} calculator data missing")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--with-handbook", action="store_true", help="Use CUHK handbook coverage for JS4472")
    args = parser.parse_args()
    roster = read(STAGE / "roster.json")
    hku = json.loads(fetch(HKU))
    cuhk = json.loads(fetch(CUHK))
    polyu = polyu_settings(fetch(POLYU))
    data = polyu["data"]
    codes = {
        "HKU": {"JS" + p["programme_code"] for faculty in hku["data"]["programme"].values()
                for p in faculty.values() if re.fullmatch(r"\d{4}", p.get("programme_code") or "")},
        "CUHK": {p["code"] for p in cuhk},
        "PolyU": {row["JUPAS Code"] for row in data["ADMISSIONS"]},
    }
    report = {}
    for institution, url, payload in (("HKU", HKU, hku), ("CUHK", CUHK, cuhk), ("PolyU", POLYU, polyu)):
        listed = {code for code, p in roster.items() if p["institution"] == institution}
        feed = codes[institution]
        if not listed or not feed:
            raise ValueError(f"{institution}: empty feed or listing")
        report[institution] = dict(url=url, listed=len(listed), matched=len(feed & listed),
                                   missing=sorted(listed - feed), extra=sorted(feed - listed))
        print(institution, report[institution])
        write(STAGE / f"{institution}_feed.json", payload)
    report["PolyU"]["missing_weight_tables"] = sorted(c for c in codes["PolyU"] if not data.get(c))
    # Keep official requirements for missing programmes without inventing
    # weighting rules or copying a predecessor's historical score.
    missing = {}
    for key, institution in INSTITUTION_LABEL.items():
        for code in report.get(institution, {}).get("missing", []):
            entry = roster[code]
            html = fetch(entry["url"].rstrip("/") + "/")
            record = parse_programme(html, code, key, entry)
            if not record["requirements"].get("programme_core"):
                raise ValueError(f"{code}: no requirements on JUPAS")
            missing[code] = record
    write(STAGE / "missing_feed_details.json", missing)
    write(STAGE / "feed_coverage.json", report)
    unresolved = set(missing)
    if args.with_handbook and "JS4472" in report["CUHK"]["missing"]:
        from stage_cuhk_2027 import handbook_records
        row = handbook_records()["JS4472"]
        if row["formula"] and row["weight"] and row["requirement"]:
            unresolved.remove("JS4472")
            print("JS4472 covered by CUHK handbook. Confirm against the calculator when available.")
    if unresolved or any(r["extra"] for r in report.values()) or report["PolyU"]["missing_weight_tables"]:
        raise SystemExit("Review differences in feed_coverage.json before using these feeds")


if __name__ == "__main__":
    main()
