"""Exercise the annual switch and a rollback on one browser origin."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from test_site_common import ROOT, launch_browser, serve, site_path


def check_switch(page, base, site):
    original = "jupas-staging-profiles"
    newer = original + "-2027"
    active = "jupas-staging-active-profile-id"
    lang = json.loads((ROOT / "data/raw/subjects.canonical.json").read_text())["category_c"]
    grades = {"English Language": "5", "Chinese Language": "4", "Mathematics (Compulsory Part)": "4",
              "Citizenship and Social Development": "A", "elective-1:subject": "History", "History": "4",
              "cat-c:subject": lang[2], lang[2]: "N2"}
    old = [{"id": str(i), "name": f"Student {i}", "admissionCycle": 2026, "grades": grades,
            "pickedCodes": ["JS2020", None, "JS4501", "JS9775", "JS4502"], "retakenSubjects": ["History"]}
           for i in range(1, 4)]
    page.goto(base + "/robots.txt")
    page.evaluate("""data => {
        for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
    }""", {original: json.dumps(old), active: "2", "jupas-staging-lang": "en"})

    def read(key):
        return page.evaluate("key => JSON.parse(localStorage.getItem(key))", key)

    def visit(year, code):
        # Only replace the temporary link. The two static builds stay intact.
        if site.readlink() != site_path(year):
            site.unlink()
            site.symlink_to(site_path(year), target_is_directory=True)
        page.goto(base + "/?p=" + code, wait_until="domcontentloaded")
        expect(page.locator(".detail-panel .detail-header .eyebrow")).to_contain_text(code)
        expect(page.locator(".profile-chip-name")).to_have_text("Student 2")

    visit(2026, "JS2020")
    assert read(original) == old and read(newer) is None
    visit(2027, "JS4472")
    notice = page.locator(".plan-notice")
    expect(notice).to_contain_text("2026")
    expect(notice).to_contain_text("A1 · JS2020")
    expect(notice).to_contain_text("B4 · JS9775")
    assert read(newer) == read(original) == old
    notice.get_by_role("button", name="Clear unavailable choices").click()
    expect(notice).not_to_contain_text("JS2020")
    notice.get_by_role("button", name="Dismiss").click()

    def pick(label, subject, grade):
        select = page.get_by_label(label, exact=True)
        select.select_option(value=subject)
        select.locator("..").get_by_role("radio", name=grade, exact=True).click()

    pick("Category C language 2", lang[0], "B2")
    pick("Applied Learning (ApL)", "Health Care Practice", "Dist II")
    pick("Second ApL subject", "Cultural and Creative Product Design", "Dist I")
    page.locator("button.legacy-toggle").click()
    page.locator(".ls-field").get_by_role("radio", name="4", exact=True).click()
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key))[1].grades['Liberal Studies'] === '4'", arg=newer)
    updated = read(newer)
    assert read(original) == old
    assert updated[0] == old[0] and updated[2] == old[2]
    assert updated[1]["admissionCycle"] == 2027
    assert updated[1]["pickedCodes"] == [None, None, "JS4501", None, "JS4502"]
    assert updated[1]["grades"][lang[0]] == "B2"
    assert updated[1]["grades"]["Cultural and Creative Product Design"] == "Attained with Distinction (I)"
    visit(2026, "JS2020")
    assert read(original) == old and read(newer) == updated
    visit(2027, "JS4472")
    assert read(original) == old and read(newer) == updated
    expect(notice).to_have_count(0)
    print("The same origin kept both years' choices, grades, retakes and active profile after rollback.")

    # The explicit Start fresh action covers every local admission year.
    page.on("dialog", lambda dialog: dialog.accept())
    page.locator(".profile-chip-button").click()
    page.get_by_role("menuitem", name="Start fresh (clear everything)").click()
    page.wait_for_function("key => !localStorage.getItem(key)", arg=original)
    expect(page.locator(".profile-chip-name")).not_to_have_text("Student 2")
    page.reload(wait_until="domcontentloaded")
    expect(page.locator(".profile-chip-name")).not_to_have_text("Student 2")
    assert read(original) is None
    reset = read(newer)
    assert len(reset) == 1 and not reset[0]["grades"] and not reset[0]["pickedCodes"]
    assert not page.page_errors(), page.page_errors()
    print("Start fresh removed both sets of synthetic profiles.")


if __name__ == "__main__":
    with TemporaryDirectory() as directory, sync_playwright() as playwright:
        link = Path(directory) / "site"
        link.symlink_to(site_path(2026), target_is_directory=True)
        with serve(link) as base:
            browser = launch_browser(playwright)
            expect.set_options(timeout=15000)
            check_switch(browser.new_page(viewport={"width": 1370, "height": 864}), base, link)
            browser.close()
