"""Refresh a small set of synthetic scores through EdUHK's public calculator."""
from datetime import date
import re

from playwright.sync_api import sync_playwright

from admission_cycle import REFERENCE, ROOT, read, write


PAGE = "https://pappl.eduhk.hk/score-calculator/"
ARCHIVE = REFERENCE / "EdUHK/calculator_2027.json"
REG = read(ROOT / "data/raw/subjects.canonical.json")
LANGUAGES = [REG["category_c"][i] for i in (2, 1, 4, 0)]
DIST = "Attained with Distinction (II)"
DOUBLE = {"Child Care and Development": DIST, "Child Care and Education": DIST}


def scenarios():
    for code in ["JS8507", "JS8651"]:
        for n in [2, 4]:
            yield code, dict(zip(LANGUAGES[:n], ["N1", "C2", "C2", "C2"]))
        for n in [1, 2, 3]:
            yield code, {"History": "2", **dict(zip(LANGUAGES[:n], ["N1", "C2", "C2"]))}
        yield code, DOUBLE
        yield code, {"History": "2", **DOUBLE}
    yield "JS8012", {"Geography": "4", "Physics": "4"}
    yield "JS8702", {"Physics": "4", "Biology": "4"}
    yield "JS8702", {"Integrated Science": "3", "History": "2"}
    yield "JS8714", {"Integrated Science": "3", "History": "2"}
    yield "JS8007", {"Economics": "4", "AI in Business": DIST}
    yield "JS8013", {"History": "4", "Child Care and Development": DIST}
    chi, eng, math, csd = REG["core"]
    yield "JS8714", {math: "3", "Integrated Science": "3", "History": "2"}
    yield "JS8507", {math: "2", "History": "2"}
    yield "JS8507", {math: "2", csd: "U", "History": "2"}
    yield "JS8507", {math: "2", csd: "U", "History": "2", "Biology": "2"}
    yield "JS8507", {csd: "U", "History": "2", "Biology": "2", "Chemistry": "2"}
    yield "JS8507", {math: "2", "Biology": "4"}
    hd = {chi: "3", eng: "4", math: "5", "Biology": "4"}
    yield "JS8507", hd
    yield "JS8507", {**hd, "History": "1"}
    yield "JS8507", {**hd, "History": "2"}


def sample(page, code, extras):
    page.goto(PAGE, wait_until="networkidle")
    page.locator("input").first.fill(code)
    page.get_by_role("option").first.click()
    fields = page.locator("button[id^=headlessui-listbox-button]")
    fields.nth(11).wait_for()
    if not page.get_by_text("JUPAS Score Calculator (for 2027 Entry)", exact=True).count():
        raise ValueError("Check the EdUHK calculator year")
    core = [fields.nth(i).inner_text() for i in range(4)]
    if core[-1] != "Attained":
        raise ValueError("Unexpected CSD preset")
    grades = dict(zip(REG["core"], [*core[:3], "A"], strict=True))
    options = page.get_by_role("option")

    def choose(index, label):
        fields.nth(index).click()
        labels = [s.strip() for s in options.all_text_contents()]
        options.nth(labels.index(label)).click()

    for i, subject in enumerate(REG["core"]):
        if subject in extras:
            choose(i, "Not Attained" if extras[subject] == "U" else extras[subject])
            grades[subject] = extras[subject]
    # Each academic, ApL or language elective has a subject and a grade
    # picker. Two academic rows and one of each other kind are prefilled.
    first = 4
    for group, (subjects, default) in enumerate([(REG["category_a"], 2), (REG["category_b"], 1), (LANGUAGES, 1)]):
        items = [(key, value) for key, value in extras.items() if key in subjects]
        for i, (subject, grade) in enumerate(items):
            if i >= default:
                page.get_by_role("button", name="Add Subject").nth(group).click()
            label = subject.partition(": ")[2] if subject in LANGUAGES else subject
            choose(first + 2 * i, label)
            choose(first + 2 * i + 1, grade + " (Pass)" if subject in LANGUAGES else grade)
            grades[subject] = grade
        first += 2 * max(default, len(items))
    if not extras.keys() <= grades.keys():
        raise ValueError(f"{code}: unmapped EdUHK elective")
    page.get_by_role("button", name="Calculate", exact=True).click()
    # The total animates for about one second. Read the settled value.
    page.wait_for_timeout(2200)
    body = page.locator("body").inner_text()
    total = re.search(r"Your Total Score\s+(\d+\.\d+)", body)
    if not total and "Requirement not meet" not in body:
        raise ValueError(f"{code}: check the EdUHK calculator response")
    return {"code": code, "grades": grades, "total": float(total[1]) if total else None}


def refresh():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        cases = []
        for code, extras in scenarios():
            case = sample(page, code, extras)
            cases.append(case)
            print(code, extras, case["total"], flush=True)
        browser.close()
    write(ARCHIVE, {"source": PAGE, "retrieved": date.today().isoformat(), "cases": cases})


if __name__ == "__main__":
    refresh()
