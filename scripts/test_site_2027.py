"""Smoke-test the isolated 2027 static build, including saved plans and grade inputs."""
import hashlib
import json
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from test_programme_links import check_link
from test_site_common import (
    ROOT, check_entry_examples, check_mobile_header, check_shared_plan, launch_browser, serve, site_path, static_checks,
)


SITE = site_path(2027)
WORKBOOK = "2027-JUPAS-Cal.xlsx"
GRADES = {
    "Chinese Language": "3", "English Language": "3", "Mathematics (Compulsory Part)": "3",
    "Citizenship and Social Development": "A", "Biology": "5", "Physics": "4",
    "elective-1:subject": "Biology", "elective-2:subject": "Physics",
}


def read(path):
    return (SITE / path).read_text(encoding="utf-8")


def profile_page(browser, width, language="en", previous=False):
    page = browser.new_page(viewport={"width": width, "height": 860})
    profile = {
        "id": "default", "name": "Guest", "grades": GRADES,
        "admissionCycle": 2026 if previous else 2027,
        "pickedCodes": ["JS2020", None, "JS6004"] if previous else ["JSSU66", "JS4501", "JSSY03"],
    }
    # Do not replace the state we are testing on a reload.
    key = "jupas-staging-profiles" if previous else "jupas-staging-profiles-2027"
    page.add_init_script(f"""
        if (!localStorage.getItem('{key}')) {{
          localStorage.setItem('jupas-staging-lang', {json.dumps(language)});
          localStorage.setItem('{key}', {json.dumps(json.dumps([profile]))});
        }}
    """)
    return page


def check_details(browser, base, width, language):
    page = profile_page(browser, width, language)
    page.goto(base + "/?p=JSSU66", wait_until="domcontentloaded")
    detail = page.locator(".detail-panel")
    expect(detail.locator(".detail-header .eyebrow")).to_contain_text("JSSU66")
    expect(detail.locator(".score-context-score em")).to_contain_text("2026")
    expect(detail.locator(".score-context-score strong")).to_have_text("18.00")
    entry = detail.locator(".entry-score")
    expect(entry.locator("summary")).to_contain_text("2027")
    expect(entry.locator("summary strong")).to_have_text("19.80")
    expect(detail.locator(".detail-selection")).to_contain_text(
        "Prepare for both" if language == "en" else "請同時準備面試及筆試")
    entry.locator("summary").click()
    expect(entry.locator("p").first).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    page.goto(base + "/?p=JS5300", wait_until="domcontentloaded")
    expect(detail.locator(".detail-header .eyebrow")).to_contain_text("JS5300")
    activities = detail.locator(".detail-selection")
    expect(activities).to_contain_text("May or June 2027" if language == "en" else "2027年5月或6月")
    expect(activities).to_contain_text("excludes the bonus" if language == "en" else "不包括這些額外分數")
    expect(activities.locator(".detail-selection-item")).to_have_count(0)
    page.goto(base + "/?p=JS3240", wait_until="domcontentloaded")
    expect(detail.locator(".detail-header .eyebrow")).to_contain_text("JS3240")
    descriptions = detail.locator(".formula-year-grid .formula-text")
    expect(descriptions).to_have_count(2)
    expect(descriptions.first).to_contain_text("best 3 of the rest" if language == "en" else "其餘最佳 3 科")
    expect(descriptions.last).to_contain_text("Best 5 subjects" if language == "en" else "最佳 5 科")
    page.goto(base + "/?p=JSSU75", wait_until="domcontentloaded")
    expect(detail.locator(".detail-header .eyebrow")).to_contain_text("JSSU75")
    expect(detail).to_contain_text("JS9775")
    expect(detail.locator(".detail-badges .status.new")).to_have_text(
        "New JUPAS code for 2027" if language == "en" else "2027 年新聯招編號")
    expect(detail.locator(".detail-badges .band")).to_be_visible()
    expect(detail.locator(".benchmark-card")).to_have_count(2)
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    if language == "zh":
        for code, text in [("JS4501", "延伸單元"), ("JSSW01", "最佳五科分數只屬估算"),
                           ("JS3337", "甲類選修科"), ("JSST03", "組合科學")]:
            page.goto(base + "/?p=" + code, wait_until="domcontentloaded")
            expect(detail.locator(".detail-header .eyebrow")).to_contain_text(code)
            expect(detail).to_contain_text(text)
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    if language == "en":
        for code, text in [
            ("JSSY03", "No 2026 admission score is available"),
            ("JSSW01", "15.4"),
            ("JS4502", "30-50"),
            ("JS8507", "CSD earns no points"),
            ("JS3648", "2 Category A electives"),
            ("JSST03", "2012–2023"),
        ]:
            page.goto(base + "/?p=" + code, wait_until="domcontentloaded")
            expect(detail.locator(".detail-header .eyebrow")).to_contain_text(code)
            expect(detail).to_contain_text(text)
            if code == "JSSY03":
                expect(detail.locator(".benchmark-card")).to_have_count(0)
            if code == "JSSW01":
                expect(detail.locator(".benchmark-card")).to_have_count(1)
                expect(detail.locator(".benchmark-card")).to_contain_text("Mean")
    assert not page.page_errors(), page.page_errors()
    page.close()
    print(f"Checked {language} detail and entry scores at {width}px.")


def check_grade_summary(page):
    """Catch clipped labels even when the page itself still fits the screen."""
    cells = page.locator(".grade-panel .grade-title-summary .grade-summary-cell")
    for width in (1370, 921, 390, 320):
        page.set_viewport_size({"width": width, "height": 720})
        expect(page.locator("main.layout-" + ("desktop" if width >= 921 else "mobile"))).to_be_visible()
        expect(cells).to_have_count(14)
        assert {"5**", "Grade 5", "D1", "D2"} <= set(cells.locator("em").all_text_contents())
        page.evaluate("document.fonts.ready")
        clipped = cells.evaluate_all("""cells => cells.filter(cell => {
            const box = cell.getBoundingClientRect();
            const row = cell.parentElement.getBoundingClientRect();
            if (box.left < row.left - 1 || box.right > row.right + 1) return true;
            return [...cell.querySelectorAll("b,em")].some(label => {
                const range = document.createRange();
                range.selectNodeContents(label);
                const text = range.getBoundingClientRect();
                return !text.width || text.left < box.left - 1 || text.right > box.right + 1;
            });
        }).map(cell => cell.textContent)""")
        assert not clipped, (width, clipped)


def check_grade_inputs(browser, base):
    page = profile_page(browser, 1370, previous=True)
    page.goto(base + "/?p=JSSU66", wait_until="domcontentloaded")
    notice = page.locator(".plan-notice")
    expect(notice).to_contain_text("A1 · JS2020")
    expect(notice).to_contain_text("2026")
    notice.get_by_role("button", name="Clear unavailable choices").click()
    expect(notice).not_to_contain_text("JS2020")
    notice.get_by_role("button", name="Dismiss").click()
    expect(notice).to_have_count(0)
    saved = "JSON.parse(localStorage.getItem('jupas-staging-profiles-2027'))[0]"
    page.wait_for_function(saved + ".admissionCycle === 2027")
    assert page.evaluate(saved + ".pickedCodes") == [None, None, "JS6004"]

    def pick(label, subject, grade):
        control = page.get_by_label(label, exact=True)
        control.select_option(value=subject)
        button = control.locator("..").get_by_role("radio", name=grade, exact=True)
        button.click()
        expect(button).to_have_attribute("aria-checked", "true")

    chinese = page.locator(".grade-panel-body .grade-buttons").first
    chinese.get_by_role("radio", name="5**", exact=True).click()
    languages = json.loads(read("data/raw/subjects.canonical.json"))["category_c"]
    for idx, (subject, grade) in enumerate([(languages[0], "C1"), (languages[2], "N1"),
                                            (languages[3], "Grade 5"), (languages[5], "D")]):
        pick("Category C language" + (f" {idx + 1}" if idx else ""), subject, grade)
    pick("Applied Learning (ApL)", "Film and Transmedia", "Dist II")
    second = page.get_by_label("Second ApL subject", exact=True)
    expect(second.locator('option[value="Film Production"]')).to_be_disabled()
    pick("Second ApL subject", "Health Care Practice", "Dist I")
    expect(page.locator(".elective-limit")).to_be_visible()
    page.locator("button.legacy-toggle").click()
    page.locator(".ls-field").get_by_role("radio", name="4", exact=True).click()
    expect(page.locator(".legacy-policy")).to_contain_text("Liberal Studies")
    page.reload(wait_until="domcontentloaded")
    expect(page.get_by_label("Category C language 4", exact=True)).to_have_value(languages[5])
    expect(page.get_by_label("Second ApL subject", exact=True)).to_have_value("Health Care Practice")
    grades = page.evaluate(saved + ".grades")
    assert grades["Liberal Studies"] == "4" and grades[languages[5]] == "D"
    assert grades["Health Care Practice"] == "Attained with Distinction (I)"
    assert grades["Film and Transmedia"] == "Attained with Distinction (II)"
    assert grades["Citizenship and Social Development"] == "A"
    check_grade_summary(page)
    assert not page.page_errors(), page.page_errors()
    page.close()
    print("Checked 2026 plan migration, sparse choices, four languages, two ApL results and LS/CSD.")


def check_workbook(browser, base):
    page = browser.new_page(viewport={"width": 360, "height": 760})
    page.goto(base + "/excel/")
    expected = SITE / "excel" / WORKBOOK
    link = page.locator("a[download]")
    if expected.exists():
        published = expected.read_bytes()
        version = (SITE / "data/processed/JUPAS_2027_Unified_Data.version").read_text().strip()
        sources = [ROOT / name / "2027" for name in ("build", "downloads")]
        matching = [d for d in sources if (d / WORKBOOK).is_file() and (d / "verified.json").is_file()
                    and (d / WORKBOOK).read_bytes() == published]
        assert matching, "The site workbook differs from the verified source files"
        receipts = [json.loads((d / "verified.json").read_text()) for d in matching]
        assert any(r["version"] == version and r["sha256"] == hashlib.sha256(published).hexdigest() for r in receipts)
        with page.expect_download() as result:
            link.click()
        assert result.value.suggested_filename == WORKBOOK
        assert result.value.path().read_bytes() == published
    else:
        expect(link).to_have_count(0)
        assert page.request.get(base + "/excel/" + WORKBOOK).status == 404
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    page.close()
    print("Checked Excel download." if expected.exists() else "Checked fallback without a verified workbook.")


def main():
    static_checks(SITE, 2027, 432)
    with serve(SITE) as base, sync_playwright() as pw:
        browser = launch_browser(pw)
        expect.set_options(timeout=15000)
        check_mobile_header(browser, base, 2027)
        for width, layout in [(1370, "desktop"), (390, "mobile")]:
            check_link(browser, base, layout, width)
            check_shared_plan(browser, base, 2027, width)
            for lang in ("en", "zh"):
                check_details(browser, base, width, lang)
        check_grade_inputs(browser, base)
        check_entry_examples(browser, base, 2027)
        check_workbook(browser, base)
        browser.close()


if __name__ == "__main__":
    main()
