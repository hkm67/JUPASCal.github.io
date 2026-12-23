"""Open the self-contained maintainer reports without a web server."""
import argparse
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect

from test_site_common import ROOT, launch_browser


def exercise(browser, file, width, screenshots):
    assert file.is_file(), file
    # Playwright WebKit also blocks file:// when offline. Reject network
    # requests explicitly so local reports remain testable in all engines.
    page = browser.new_page(viewport={"width": width, "height": 940},
                            offline=browser.browser_type.name != "webkit")
    errors = []

    def block_network(route):
        errors.append(f"Unexpected network request to {route.request.url}")
        route.abort()

    page.route(re.compile(r"^https?://"), block_network)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(file.as_uri())
    expect(page.locator("#status")).to_have_text("Recorded checks passed")
    year = page.evaluate("stats.cycle")
    total = 432 if year == "2027" else 422
    expect(page.locator("#results button")).to_have_count(total)
    detail = page.locator("#detail")
    expect(detail.locator(".code")).to_contain_text("JS4501")
    if screenshots:
        screenshots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=screenshots / f"coverage-{year}-{width}.png")
    page.locator("#scope summary").click()
    expect(page.locator("#seeds")).to_contain_text("Seeds")
    missing = page.evaluate("stats.missing")
    expect(page.locator("#methods code")).to_have_count(len(missing))
    if missing:
        expect(page.locator("#scope summary")).to_contain_text("omitted")
        expect(page.locator("#methods code")).to_have_text(missing)
    else:
        expect(page.locator("#scope summary")).not_to_contain_text("omitted")
    groups, distinct = page.evaluate("[stats.groups, stats.distinctByGroup]")
    rows = page.locator("#samples tbody tr")
    expect(rows).to_have_count(len(groups))
    for index, (name, count) in enumerate(groups.items()):
        expect(rows.nth(index).locator("td")).to_have_text([f"{count:,}", f"{distinct[name]:,}"])
    assert page.locator("#methods").evaluate("e => e.scrollWidth <= e.clientWidth")
    if screenshots:
        page.locator("#scope").screenshot(path=screenshots / f"scope-{year}-{width}.png")
    page.locator("#scope summary").click()
    search = page.locator("#query")
    if page.evaluate("Boolean(stats.cohort)"):
        for code, explanation in (("js6884", "rounding"), ("jsst03", "Applied Learning")):
            search.fill(code)
            expect(detail.locator(".cohort")).to_contain_text(explanation)
    search.fill("jssu66")
    expect(page.locator("#results button")).to_have_count(1)
    expect(detail.locator(".code")).to_contain_text("JSSU66")
    if year == "2027":
        expect(detail.get_by_role("link", name="Selection source 2")).to_have_attribute(
            "href", "https://admissions.hkmu.edu.hk/ug/jupas-interview/")
        search.fill("jssu75")
        expect(detail.locator(".code")).to_contain_text("New code")
        reference = detail.locator("details.benchmark")
        reference.locator("summary").click()
        expect(reference).to_contain_text("2026 results under 2026 rules")
        expect(reference.locator(".measure b")).to_have_text(["17", "15"])
        expect(reference.get_by_role("link")).to_have_attribute("href", "https://admissions.hkmu.edu.hk/ug/jupas/")
        search.fill("js8012")
        expect(reference.locator("summary")).to_contain_text("recalculated under 2027 rules")
        search.fill("js4472")
        expect(reference).to_have_count(0)
        expect(detail).to_contain_text("No comparable 2026 score")
    search.fill("no such programme")
    expect(detail).to_contain_text("No matches")
    search.clear()
    page.locator("#school").select_option("CUHK")
    page.locator("#view").select_option("cases")
    page.locator('[data-code="JS4502"]').click()
    assert page.url.endswith("#JS4502")
    page.reload()
    expect(detail.locator(".code")).to_contain_text("JS4502")
    if page.evaluate("Boolean(stats.jupas)"):
        core = detail.locator("details").filter(has_text="Electives used for the JUPAS core checks")
        core.locator("summary").click()
        expect(core).to_contain_text("2,187 combinations")
        expect(core.locator(".tiles")).to_be_visible()
        expect(core.locator(".tiles")).to_have_count(1)
    route = detail.locator("details").filter(has_text="Entry route 1")
    route.locator("summary").click()
    expect(route).to_contain_text("Mathematics")
    page.locator("#view").select_option("absent")
    expect(page.locator("#results button")).to_have_count(18 if year == "2027" else 11)
    if year == "2027":
        for flag, count in (("newCode", 15), ("recalculated", 60), ("different", 63), ("review", 6), ("pending", 114)):
            page.locator("#view").select_option(flag)
            expect(page.locator("#results button")).to_have_count(count)
    # Exercise the details of every programme, including the longest source notes.
    failures = page.evaluate("""() => rows.filter(row => {
        display(row);
        return !el("detail").innerText.includes(row.code)
            || /undefined|NaN/.test(el("detail").textContent)
            || document.documentElement.scrollWidth > innerWidth + 1;
    }).map(p => p.code)""")
    assert not failures, failures[:10]
    assert not errors, errors
    print(f"Checked {total} programme details and report controls in {file.name} at {width}px.")
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = launch_browser(pw)
        expect.set_options(timeout=15000)
        for report in args.files or [ROOT / f"build/verification{s}/coverage.html" for s in ("", "-2027")]:
            for width in (1370, 390, 320):
                exercise(browser, report.resolve(), width, args.screenshots)
        browser.close()
