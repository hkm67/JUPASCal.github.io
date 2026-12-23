"""Build 2027 selection notices using only this intake's public evidence.

Before/after labels come from explicit institutional windows, or dates that
fall wholly on one side of the tentative release date. An unspecified July
interview is never assigned to a side. A continuous range is not two rounds.
"""
from collections import Counter
from copy import deepcopy
from datetime import date
import re

from admission_cycle import ENTRY, REFERENCE, STAGE, read, write

DIRECTORY = REFERENCE / "Selection"
RELEASE = date(2027, 7, 14)
TYPES = {"interview", "portfolio", "audition", "physical-test", "practical-test",
         "written-test", "aptitude-test", "oea"}
SIDES = {"before": "pre-results", "after": "post-results"}
PRE, POST = SIDES.values()
BOTH = "both"


def timing_for_window(description):
    """Classify the reviewed CityU/PolyU date fields only, never arbitrary prose."""
    value = description.lower().strip().replace("–", "-").removeprefix("tentative: ")
    before = re.search(r"(?:before|prior to) the (?:announcement|release) of (?:the )?hkdse results", value)
    after = re.search(r"after (?:the (?:announcement|release) of (?:the )?hkdse results|the hkdse results are announced)", value)
    if before or after:
        if before and after:
            return BOTH
        return PRE if before else POST
    if re.fullmatch(r"\d{1,2}(?:-\d{1,2})? july 2027", value):
        days = [date(ENTRY, 7, int(n)) for n in value.split(" ")[0].split("-")]
        if max(days) < RELEASE:
            return PRE
        if min(days) > RELEASE:
            return POST
        return None
    if value in ("early july 2027", "in june") or re.fullmatch(
        r"(?:early/mid-|early to mid-|early-|mid-|\d+-\d+ )?(?:may|june) 2027", value
    ):
        return PRE
    if value in ("late july to early august 2027", "late july, if necessary"):
        return POST
    if value in ("june/july 2027", "july 2027", "early to mid-july 2027", "mid-july 2027",
                 "june/july", "june / july", "june/july, if necessary", "july or august",
                 "between may and july", "between may and august", "july"):
        return None
    raise ValueError(f"Review the 2027 interview date before assigning timing: {description!r}")


def event(kind, when, timing=None, *, salience="optional", **extra):
    return {"type": kind, "when": when, "timing": timing, "salience": salience, **extra}


def add_source(record, url):
    if url not in record["selection_sources"]:
        record["selection_sources"].append(url)


def scheduled(table_row, record):
    if not table_row:
        record["selection_notes"].append("No regular interview session is listed in the published table.")
        return
    if table_row.get("pending"):
        record["selection_status"] = "unpublished"
        record["selection_notes"].append("The university has not yet announced the interview schedule.")
        return
    if "date" in table_row:
        record["non_academic"].append(event("interview", table_row["date"], date=table_row["date"]))
        return
    windows = {k: table_row[k] for k in SIDES if table_row.get(k)}
    if not windows:
        raise ValueError(f"Review interview row {table_row}")
    timing = BOTH if len(windows) == 2 else SIDES[next(iter(windows))]
    when = " · ".join(f"{value} ({k} results)" for k, value in windows.items())
    record["non_academic"].append(event("interview", when, timing, **windows))
    if table_row.get("priority_before"):
        record["selection_notes"].append("HKU encourages shortlisted applicants to attend before results. Outstanding interview performance may receive priority.")


def polyu(row, record):
    if not row:
        record["selection_status"] = "unpublished"
        return
    when = row["date"]
    timing = timing_for_window(when)
    # The schedule is titled 'interview' even where the activity is only a test.
    if row["mode"] == "Aptitude Test":
        kind = "aptitude-test"
    else:
        kind = "interview"
    record["non_academic"].append(event(kind, when, timing, date=when, format=row["mode"]))


def cityu(row, record):
    status = row["status"]
    if status == "when-necessary":
        record["non_academic"].append(event("interview", "When necessary"))
    elif status == "selective":
        when = row["date"]
        record["non_academic"].append(event("interview", when, timing_for_window(when), date=when, format=row["format"]))
    elif status == "not-required":
        record["selection_notes"].append("CityUHK lists no interview requirement.")
    else:
        raise ValueError(f"Unknown CityUHK interview status {status}")


def hkmu(condition, table, record):
    if condition == "General":
        record["selection_notes"].append("HKMU lists no interview requirement.")
        return
    row = table["conditions"][condition]
    # 'Before or after' leaves the actual side undetermined for this student.
    when = row["window"].capitalize() + " the release of HKDSE results"
    for kind in ("interview", "written-test"):
        if kind == "written-test" and "written test" not in row["mode"].lower():
            continue
        record["non_academic"].append(event(kind, when, SIDES.get(row["window"]), format=row["mode"],
                                            salience="required" if kind == "interview" else "optional"))
    record["selection_notes"].append("The interview is compulsory for selected applicants. Check the invitation for the exact format and date.")


def apply_notices(out, details, notices):
    """Overlay confirmed duties, exemptions and programme-specific schedules.

    Source groups keep common policies in one place. Never silently overwrite
    the timing in a scraped schedule with a hand-reviewed programme note.
    """
    for notice in notices:
        for code in notice["codes"]:
            record = out[code]
            for source in notice.get("sources", []):
                add_source(record, source)
            if "programme_sources" in notice:
                add_source(record, notice["programme_sources"][code])
            if "check" in notice:
                sentence = " ".join((details[code]["requirements"]["raw_text"] + " "
                                     + (details[code].get("short_description") or "")).split())
                if notice["check"].casefold() not in sentence.casefold():
                    raise ValueError(f"Recheck JUPAS selection requirements for {code}: {notice['check']}")
            if "status" in notice:
                record["selection_status"] = notice["status"]
            if "note" in notice:
                record["selection_notes"].append(notice["note"])
            for item in notice.get("items", []):
                record["non_academic"].append(deepcopy(item))
            for kind, fields in notice.get("amend", {}).items():
                existing = next((r for r in record["non_academic"] if r["type"] == kind), None)
                if not existing or not set(fields) <= {"salience", "scored", "format"}:
                    raise ValueError(f"Check the {kind} notice for {code}")
                existing.update(fields)


def validate(code, row):
    if row["selection_status"] not in ("verified", "unpublished", "review"):
        raise ValueError(f"Invalid selection status for {code}")
    if not row["selection_sources"] or any(not url.startswith("https://") for url in row["selection_sources"]):
        raise ValueError(f"Missing selection sources for {code}")
    items = row["non_academic"]
    if len({item["type"] for item in items}) != len(items):
        raise ValueError(f"Duplicate selection type for {code}")
    for item in items:
        if (item["type"] not in TYPES or item.get("timing") not in (PRE, POST, BOTH, None)
                or item.get("salience") not in ("required", "weighty", "optional") or not item.get("when")):
            raise ValueError(f"Check selection notice {code}: {item}")
        if re.search(r"\b20(?!27)\d\d\b", " ".join(str(item.get(k)) for k in ("when", "date", "before", "after"))):
            raise ValueError(f"Out-of-cycle selection date for {code}")


def build(roster, details, review, baseline):
    """One explicit status per programme. Deliberately ignore previous-cycle data."""
    data = read(DIRECTORY / "schedules.json")
    notes = read(DIRECTORY / "programme_notices.json")
    hkmu_calc = read(REFERENCE / "HKMU/calculator.json")
    tables = data["schedules"]
    tables["CityUHK"] = read(DIRECTORY / "cityu.json")
    if data["entry"] != ENTRY or notes["entry"] != ENTRY or hkmu_calc["entry"] != ENTRY:
        raise ValueError("Check interview snapshot year")
    if notes["tentative_results"] != RELEASE.isoformat():
        raise ValueError("Recheck calendar-based interview windows against the results date")
    if tables["HKMU"]["calculator_sha256"] != hkmu_calc["sha256"]:
        raise ValueError("Refresh both HKMU snapshots together")
    if set(roster) != set(details):
        raise ValueError("Selection roster and JUPAS programme details disagree")
    for school, table in tables.items():
        expected = {k for k, r in roster.items() if r["institution"] == school}
        if school == "HKMU":
            expected |= {k for k in roster if k.startswith("JSSU")}
            actual = set(hkmu_calc["programmes"])
        else:
            actual = set(table["programmes"])
        if school == "HKBU":
            expected -= set(notes["hkbu_unscheduled"])
        if expected != actual:
            raise ValueError(f"Check {school} selection coverage: {sorted(expected ^ actual)}")

    out = {}
    for code, info in roster.items():
        school = "HKMU" if code.startswith("JSSU") else info["institution"]
        record = out[code] = {"non_academic": [], "selection_status": "unpublished",
                              "selection_sources": [info["url"]], "selection_notes": []}
        for source in notes["school_sources"].get(school, []):
            add_source(record, source)
        if school not in tables:
            continue
        table = tables[school]
        row = table.get("programmes", {}).get(code)
        page = (row or {}).get("page")
        add_source(record, table["source"] + (f"?page={page}" if page else ""))
        if school == "HKBU" and row is None:
            continue
        record["selection_status"] = "verified"
        if school == "HKMU":
            hkmu(hkmu_calc["programmes"][code]["interview_code"], table, record)
        elif school == "CityUHK":
            cityu(row, record)
        elif school == "PolyU":
            polyu(row, record)
        else:
            scheduled(row, record)
            if school == "HKU":
                record["selection_notes"].append(
                    "HKU interviews all non-school candidates and those eligible for flexible admission."
                )
                if row.get("before") and row.get("after"):
                    record["selection_notes"].append("Candidates normally attend only one of the two sessions.")

    apply_notices(out, details, notes["notices"])
    for code, record in out.items():
        validate(code, record)
        for item in record["non_academic"]:
            # The structured interview display shows format and windows together.
            if item["type"] == "interview" and item.get("format") and not any(
                    item.get(field) for field in ("date", "before", "after")):
                item["date"] = item["when"]
    return out


if __name__ == "__main__":
    programmes = build(read(STAGE / "roster.json"), read(STAGE / "details_2027.json"), {}, {})
    write(STAGE / "selection_2027.json", programmes)
    print("2027 selection checks", dict(Counter(v["selection_status"] for v in programmes.values())))
    print("Confirmed or conditional activities", dict(Counter(
        item["type"] for v in programmes.values() for item in v["non_academic"])))
