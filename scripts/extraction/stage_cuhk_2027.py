"""Extract CUHK's 2027 entry tables. Use the calculator feed for comparison only.

Handbook: https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf
Run after check_2027_feeds.py. No historical scores are imported here.
The calculator syntax covers standard minima and multipliers only. Preserve
the raw cells for the manual checks (exceptions, subject restrictions and caps).
"""
import re

import pdfplumber

from admission_cycle import REFERENCE, STAGE, read, write

PDF = REFERENCE / "CUHK/Useful-Information-for-JUPAS-Applicants-2027.pdf"
OUTPUT = STAGE / "CUHK_2027_requirements.json"
# Column starts in points in the landscape programme tables, pp. 2–16.
COLUMNS = {"name": 96, "CHI": 268, "ENG": 318, "MATH": 353, "CSD": 392,
           "first": 429, "second": 551, "notes": 673, "formula": 826, "weight": 916}
SUBJECTS = {
    "Chinese": "ACHIN", "English": "AENGL", "Mathematics": "AMATH",
    "M1/M2": "AMTH1,AMTH2", "Biology": "ABIOL", "Chemistry": "ACHEM",
    "Physics": "APHYS", "DAT": "ADATE", "ICT": "AINCT", "BAFS": "ABAFS",
    "Economics": "AECON", "Geography": "AGEOG", "Tech and Living (FST)": "ATLFS",
    "Health Management & Social Care": "AHMSC",
}
FORMULA_TERMS = {"Chi": "ACHIN", "Eng": "AENGL", "Math": "AMATH",
                 "Best of Bio/Chem": "Best(1,[ABIOL,ACHEM])", "M1 / M2": "Best(1,[AMTH1,AMTH2])"}


def extract_rows(pdf_path=PDF):
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages[1:16]:
            words = page.extract_words()
            labels = [w for w in words if w["x0"] < 94 and
                      re.fullmatch(r"JS4\d{3}|Note|Remarks:", w["text"])]
            for start, end in zip(labels, labels[1:]):
                code = start["text"]
                if not code.startswith("JS"):
                    continue
                # Some notes start 5 pt above the baseline of the code.
                row = [w for w in words if start["top"] - 7 <= w["top"] < end["top"] - 7]
                fields = {}
                if code == "JS4468":  # A merged footnote spans all six minimum grades.
                    note = [w for w in row if 268 <= w["x0"] < 673 and w["top"] > start["top"] + 10]
                    fields["exception"] = " ".join(w["text"] for w in note)
                    row = [w for w in row if w not in note]
                for (key, left), right in zip(COLUMNS.items(), [*list(COLUMNS.values())[1:], page.width]):
                    fields[key] = " ".join(w["text"] for w in row if left <= w["x0"] < right)
                if code == "JS4502" and "Total score > 40" in fields["notes"]:
                    # CU Medicine's ≥ is a > with a separate underline on p. 10.
                    # Require that line under the glyph before changing the text.
                    marker = next(w for w in row if w["text"] == ">" and 673 <= w["x0"] < 826)
                    if not any(e["orientation"] == "h" and abs(e["x0"] - marker["x0"]) < 1
                               and abs(e["x1"] - marker["x1"]) < 1
                               and abs(e["top"] - marker["bottom"]) < 2 for e in page.edges):
                        raise ValueError("JS4502: confirm score threshold in the CUHK handbook")
                    fields["notes_raw"] = fields["notes"]
                    fields["notes"] = fields["notes"].replace("Total score > 40", "Total score ≥ 40")
                yield code, page.page_number, fields


def elective(text):
    # Medicine prints two alternative rows, with the same minimum level.
    text = re.sub(r"\([ab]\)", "", text)
    text = text.replace("One of the following options Option 1 Biology 3 Option 2 Chemistry 3",
                        "Biology or Chemistry 3")
    if text == "3 3":
        text = "3"
    names = text.removeprefix("One of the following: • ").split()
    if not names:
        raise ValueError("Empty CUHK elective cell")
    score = names.pop()
    if score not in ("3", "4", "5"):
        raise ValueError(f"Unexpected CUHK elective level in {text}")
    subjects = re.split(r" • | or ", " ".join(names)) if names else []
    return {"subject": ",".join(SUBJECTS[s] for s in subjects) or "*", "score": score}


def formula(row):
    if row["formula"] == "Best 5 subjects":
        return "Best(5)"
    expression = re.search(r"\(i\.e\. (.*?) \+ Best (\d) subjects?\)", row["weight"])
    if not expression:
        raise ValueError(f"Unknown formula: {row}")
    terms = [FORMULA_TERMS[term] for term in expression[1].split(" + ")]
    if len(terms) + int(expression[2]) != int(row["formula"][0]):
        raise ValueError(f"Incorrect subject count: {row}")
    return "+".join([*terms, f"Best({expression[2]})"])


def weights(text):
    result = []
    for clause in text.split("• "):
        if clause in ("", "--") or "must be included" in clause or "does not consider" in clause:
            continue
        match = re.fullmatch(r"(.+) \(x *([\d.]+)\)", clause.split("Note:")[0].strip())
        if not match:
            raise ValueError(f"Unknown weight: {clause}")
        names = re.sub(r"^The best (one subject|two subjects) of ", "", match[1])
        names = names.replace("M1 / M2", "M1/M2").replace("M1 or M2", "M1/M2")
        subjects = [SUBJECTS[s] for s in re.split(r", | or ", names)]
        if " or " in names or names == "M1/M2":
            count = 2 if match[1].startswith("The best two") else 1
            subjects = [f"Best({count},[{','.join(subjects)}])"]
        result.extend(f"{s}:{match[2]}" for s in subjects)
    return ",".join(result)


def sorted_pool(text):
    return ",".join(sorted(part.strip() for part in text.split(",")))


def weight_key(text):
    # Ignore display order of independent multipliers and of subjects within a pool.
    normalized = re.sub(r"\[([^]]+)\]", lambda m: "[" + sorted_pool(m[1]) + "]", text)
    return sorted(re.split(r",(?=Best\(|A\w+:)", normalized))


def requirements(row):
    req = {s: re.sub(r"\(a\)$", "", row[s]) for s in ("CHI", "ENG", "MATH", "CSD")}
    if req["CSD"] != "A" or any(req[s] not in {"2", "3", "4", "5"} for s in ("CHI", "ENG", "MATH")):
        raise ValueError(f"Unexpected CUHK core requirements: {row}")
    req["ELECT"] = [elective(row["first"]), elective(row["second"])]
    return req


def discrepancy(record, entry):
    if not entry:
        return ["Missing from CUHK calculator feed"]
    review = []
    req = entry["requirement"]
    for key in ("CHI", "ENG", "MATH"):
        if req[key].rstrip("^") != record["requirement"][key]:
            review.append(f"Calculator {key} discrepancy")

    def pool(items):
        return [(sorted_pool(item["subject"]), item["score"]) for item in items]

    if pool(req["ELECT"]) != pool(record["requirement"]["ELECT"]):
        review.append("Calculator elective discrepancy")
    if sorted(entry["formula"].split("+")) != sorted(record["formula"].split("+")):
        review.append("Calculator formula discrepancy")
    if weight_key(entry["weight"]) != weight_key(record["weight"]):
        review.append("Calculator weight discrepancy")
    return review


def handbook_records():
    records = {}
    for code, page, row in extract_rows():
        # The cross-listing on p. 11 omits the Biology/Chemistry grade. Both
        # complete listings on pp. 3 and 14 require level 3.
        if code == "JS4725" and page == 11 and row["first"] == "Biology or Chemistry":
            continue
        record = dict(jupas_code=code, source_page=page,
                      handbook=row, requirement=requirements(row), formula=formula(row),
                      weight=weights(row["weight"]))
        if code in records:
            old = records[code]
            if (any(old[k] != record[k] for k in ("requirement", "formula"))
                    or weight_key(old["weight"]) != weight_key(record["weight"])):
                raise ValueError(f"{code}: conflicting handbook listings on pp. {old['source_page']} and {page}")
            continue
        records[code] = record
    return records


def main():
    records = handbook_records()
    roster = {c: r for c, r in read(STAGE / "roster.json").items() if r["institution"] == "CUHK"}
    if not roster or set(records) != set(roster):
        raise ValueError(f"CUHK handbook/roster mismatch: {set(records) ^ set(roster)}")
    feed = {}
    for entry in read(STAGE / "CUHK_feed.json"):
        code = entry["code"]
        if code in feed and any(entry[k] != feed[code][k] for k in ("requirement", "formula", "weight")):
            raise ValueError(f"{code}: inconsistent calculator data across faculties")
        feed[code] = entry
    for code, record in records.items():
        record.update(name=roster[code]["name_en"], feed_present=code in feed,
                      review=discrepancy(record, feed.get(code)))
    write(OUTPUT, dict(sorted(records.items())))
    print(f"Staged {len(records)} CUHK programmes from the 2027 handbook")
    for code, record in records.items():
        if record["review"]:
            print(code, *record["review"])


if __name__ == "__main__":
    main()
