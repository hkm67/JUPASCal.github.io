"""Check the default site and the 2026 score corrections in the built worker."""
import json

from playwright.sync_api import expect, sync_playwright

from test_programme_links import check_link
from test_site_common import (
    check_entry_examples, check_mobile_header, check_shared_plan, launch_browser,
    open_empty_profile, serve, site_path, static_checks,
)


def check_scores(browser, base, width, lang):
    page = browser.new_page(viewport={"width": width, "height": 860})
    key = open_empty_profile(page, base, 2026, lang)
    detail = page.locator(".detail-panel")

    def open_programme(code, grades):
        # Exercise the same saved-grade path as the 2026 site. Include the
        # pointer keys, since a restored profile with orphan grades is ignored.
        profile = {"id": "default", "name": "Test", "grades": grades, "pickedCodes": [], "admissionCycle": 2026}
        page.evaluate(f"value => localStorage.setItem('{key}', value)", json.dumps([profile]))
        page.goto(base + "/?p=" + code, wait_until="domcontentloaded")
        expect(detail.locator(".detail-header .eyebrow")).to_contain_text(code)
        expect(detail.locator(".entry-score")).to_have_count(0)

    def academic(chi, eng, maths, *subjects):
        result = {"Chinese Language": chi, "English Language": eng, "Mathematics (Compulsory Part)": maths,
                  "Citizenship and Social Development": "A"}
        for idx, (subject, grade) in enumerate(subjects, start=1):
            result[f"elective-{idx}:subject"] = subject
            result[subject] = grade
        return result

    score = detail.locator(".score-context-score strong")
    science = academic("4", "4", "4", ("Biology", "4"), ("History", "4"), ("Economics", "5**"))
    open_programme("JS5101", science)
    expect(detail.locator(".detail-badges .status.pass")).to_be_visible()
    expect(score).to_have_text("21.50")
    for code, remaining in (("JS4903", 4), ("JS6224", 3)):
        open_programme(code, science)
        descriptions = detail.locator(".formula-year-grid .formula-text")
        expect(descriptions).to_have_count(2)
        for i, n in enumerate((2, remaining)):
            part = f"best {n} of the rest" if lang == "en" else f"其餘最佳 {n} 科"
            expect(descriptions.nth(i)).to_contain_text(part)
    for code in ("JS2370", "JS2950", "JS3569", "JS3624"):
        open_programme(code, science)
        expect(detail.locator(".benchmark-card")).to_have_count(1)
        expect(detail.locator(".benchmark-card")).to_contain_text("Mean" if lang == "en" else "平均")

    med = academic("5", "5", "5", ("Chemistry", "3"))
    module = "Mathematics Extended Part (Module 1)"
    med.update({"m12:module": module, module: "5"})
    open_programme("JS4501", med)
    expect(detail.locator(".detail-badges .status.fail")).to_be_visible()
    expect(score).to_have_text("18.00")
    med.update({"elective-2:subject": "Physics", "Physics": "5"})
    open_programme("JS4501", med)
    expect(detail.locator(".detail-badges .status.pass")).to_be_visible()
    expect(score).to_have_text("25.50")
    # One elective suffices at THEi. Only JSSV14 lacks the 2025 benchmark
    # and therefore uses the 2026 PE multiplier in this view.
    sport = academic("4", "4", "4", ("Physical Education", "5**"))
    for code, points in (("JSSV09", "21.00"), ("JSSV14", "28.00")):
        open_programme(code, sport)
        expect(detail.locator(".detail-badges .status.pass")).to_be_visible()
        expect(score).to_have_text(points)
    open_programme("JSST03", academic("3", "3", "3", ("Biology", "2")))
    expect(detail.locator(".detail-badges .status.fail")).to_be_visible()
    open_programme("JSST03", academic("3", "3", "3", ("Biology", "3")))
    expect(detail.locator(".detail-badges .status.pass")).to_be_visible()
    expect(score).to_have_text("14.00")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    assert not page.page_errors(), page.page_errors()
    page.close()
    print(f"Checked 2026 {lang} scores, eligibility and mean-only comparisons at {width}px.")


def main():
    site = site_path(2026)
    static_checks(site, 2026, 422)
    with serve(site) as base, sync_playwright() as pw:
        browser = launch_browser(pw)
        expect.set_options(timeout=15000)
        check_mobile_header(browser, base, 2026)
        for width, layout, lang in [(1370, "desktop", "en"), (390, "mobile", "zh")]:
            check_link(browser, base, layout, width)
            check_shared_plan(browser, base, 2026, width)
            check_scores(browser, base, width, lang)
        check_entry_examples(browser, base, 2026)
        browser.close()


if __name__ == "__main__":
    main()
