"""Check the offline preview, including a fresh session without network access."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

FILE = Path(__file__).resolve().parents[1] / "build/preview-2027/index.html"


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 820}, offline=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(FILE.as_uri())
    page.get_by_role("button", name="English", exact=True).click()
    search = page.get_by_role("searchbox")
    view = page.get_by_label("View", exact=True)
    expect(page.locator("nav button")).to_have_count(432)
    for value, count in [("new", 15), ("missing", 19), ("review", 3), ("scores", 60)]:
        view.select_option(value)
        expect(page.locator("nav button")).to_have_count(count)
    search.fill("JS1000")
    page.get_by_text("Load example").click()
    expect(page.locator(".total strong")).to_have_text("24.5")
    page.get_by_text("Edit grades").click()
    page.locator(".grade-grid .field").nth(2).get_by_role("radio", name="3", exact=True).click()
    expect(page.locator(".total")).to_contain_text("Academic minimums unmet")
    expect(page.locator(".total strong")).to_have_text("22")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    page.locator(".controls .primary").click()
    search.fill("JS1120")
    expect(page.locator("article")).to_contain_text("No published score")
    expect(page.locator("article")).to_contain_text("approval")
    view.select_option("")
    search.fill("JS4502")
    expect(page.locator(".scoring")).to_have_count(0)
    expect(page.locator("article")).to_contain_text("≥ 40")
    search.fill("JS8012")
    expect(page.locator("article")).to_contain_text("27.5")
    page.get_by_text("Original 2026 figures").click()
    expect(page.locator("details[open] dd").last).to_have_text("26")
    search.fill("JS6298")
    expect(page.locator(".core div").filter(has_text="ENGLISH").locator("dd")).to_have_text("4")
    search.fill("JS3011")
    expect(page.locator("article")).to_contain_text("No matching programmes")
    search.fill("JS4472")
    expect(page.locator("article")).to_contain_text("Missing from CUHK calculator")
    page.reload()
    expect(page.locator(".links")).to_contain_text("JS4472")
    assert not errors, errors
    page.close()
    print(f"Offline preview passed at {width}px")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for size in (1280, 390):
            check(browser, size)
        browser.close()
