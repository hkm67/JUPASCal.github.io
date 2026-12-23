"""Browser regression for programme links. Run against npm run dev or pass a local base URL."""
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright


def check_link(browser, base_url, layout, width):
    page = browser.new_page(viewport={"width": width, "height": 860})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    link = base_url.rstrip("/") + "/?p=JS6004"
    page.goto(link, wait_until="domcontentloaded")
    shell = page.locator(f"main.layout-{layout}")
    detail = shell.locator(".detail-header .eyebrow")
    expect(detail).to_contain_text("JS6004")
    assert "p" not in parse_qs(urlsplit(page.url).query), page.url

    if layout == "mobile":
        # A link opens a preview without adding anything to the comparison list.
        expect(shell.locator(".stepper-step").last).to_be_disabled()
        page.reload(wait_until="domcontentloaded")
        expect(detail).to_contain_text("JS6004")
        shell.locator(".stepper-footer-left button").click()
        expect(shell.locator(".step2-panel")).to_be_visible()
        expect(detail).to_have_count(0)

        # With existing picks, Back returns to their comparison instead.
        page.evaluate('''() => {
            const key = Object.keys(localStorage).find(k => k.startsWith("jupas-staging-profiles"));
            if (!key) throw new Error("No local profile store");
            localStorage.setItem(key, JSON.stringify([
                {id:"default", name:"Test", grades:{}, pickedCodes:["JS5101"]}
            ]));
        }''')
        page.goto(link, wait_until="domcontentloaded")
        expect(detail).to_contain_text("JS6004")
        shell.locator(".stepper-footer-left button").click()
        comparison = shell.locator(".mc-panel")
        expect(comparison).to_contain_text("JS5101")
        expect(comparison).not_to_contain_text("JS6004")

    assert not errors, errors
    page.close()
    print(f"{layout}: programme link passed")


if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5174"
    with sync_playwright() as playwright:
        chromium = playwright.chromium.launch()
        check_link(chromium, url, "desktop", 1360)
        check_link(chromium, url, "mobile", 390)
        chromium.close()
