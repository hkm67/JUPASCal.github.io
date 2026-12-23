"""Checks shared by the production build and the isolated candidate."""
from contextlib import contextmanager
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import threading
from xml.etree import ElementTree
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[1]


def launch_browser(playwright):
    engine = os.environ.get("JUPAS_BROWSER", "chromium")
    if engine not in ("chromium", "firefox", "webkit"):
        raise ValueError("JUPAS_BROWSER must be chromium, firefox or webkit")
    browser = playwright[engine].launch()
    print(f"Testing {engine} {browser.version}")
    return browser


def site_path(cycle):
    default = json.loads((ROOT / "package.json").read_text())["admissionCycle"]
    return ROOT / ("dist" if str(cycle) == default else f"build/site-{cycle}")


def static_checks(site, cycle, count):
    def read(path):
        return (site / path).read_text(encoding="utf-8")

    data = f"data/processed/JUPAS_{cycle}_Unified_Data.json"
    payload = read(data)
    assert read(data[:-4] + "version").strip() == hashlib.sha1(payload.encode()).hexdigest()[:12]
    assert set(p.name for p in (site / "data/processed").iterdir()) == {
        Path(data).name, Path(data).with_suffix(".version").name, f"programme_details_{cycle}.json",
    }
    rows = json.loads(payload)
    card = (site / "og-image.png").read_bytes()
    assert card == (ROOT / f"src/assets/og-image-{cycle}.png").read_bytes()
    assert card[:8] == b"\x89PNG\r\n\x1a\n"
    assert (int.from_bytes(card[16:20], "big"), int.from_bytes(card[20:24], "big")) == (1200, 630)
    preview = f"https://jupascal.com/og-image.png?v={cycle}"
    assert read("index.html").count(preview) == 2 and preview in read("p/index.html")
    codes = {r["jupas_code"] for r in rows}
    assert len(codes) == len(rows) == count
    assert codes == set(json.loads(read(f"data/processed/programme_details_{cycle}.json")))
    assert codes == {d.name for d in (site / "p").iterdir() if d.is_dir()}
    locations = [el.text for el in ElementTree.parse(site / "sitemap.xml").findall(".//{*}loc")]
    expected = {"https://jupascal.com/" + path for path in ["", "p/", *(f"p/{code}/" for code in codes)]}
    assert len(locations) == len(expected) and set(locations) == expected
    for row in rows:
        code = row["jupas_code"]
        html = read(f"p/{code}/index.html")
        assert f'link rel="canonical" href="https://jupascal.com/p/{code}/"' in html, code
        assert f'href="/?p={code}"' in html and str(cycle) in html, code
        assert preview in html, code
        assert "{{entryYear}}" not in html and "{{cohortYear}}" not in html, code
        metadata = [json.loads(block) for block in re.findall(
            r'<script type="application/ld\+json">(.*?)</script>', html, re.DOTALL)]
        course, = [record for record in metadata if record.get("@type") == "Course"]
        assert course["url"] == f"https://jupascal.com/p/{code}/", code
        if row["institution"] == "SSSDP":
            assert course["provider"]["name"] != "SSSDP" and course["name"] == row["name_en"].split(": ", 1)[1], code
        assert ("New JUPAS code for " + str(cycle) in html) == bool(row.get("is_new")), code
        if (row.get("score_basis") or "").endswith("_recalculated"):
            assert "Recalculated benchmark" in html and "recalculated" in course["description"], code
        if row.get("entry_score_differs"):
            assert f"Compare with the {cycle-1} formula" in html, code
    for page in ("index.html", "llms.txt", "manifest.webmanifest", "404.html"):
        html = read(page)
        assert str(cycle) in html and "{{" not in html, page
    excel = read("excel/index.html")
    if cycle == 2027:
        assert "1drv.ms" not in excel and "2027" in excel and "{{" not in excel
    else:
        assert "1drv.ms" in excel and "2027-JUPAS-Cal.xlsx" not in excel
    print(f"Checked {len(locations)} sitemap URLs, programme links and year-specific bundle.")


def check_mobile_header(browser, base, cycle):
    """Hit-test the profile control and keep the full cycle label readable."""
    page = browser.new_page(viewport={"width": 320, "height": 568}, has_touch=True)
    key = "jupas-staging-profiles" + ("" if cycle == 2026 else f"-{cycle}")
    profiles = [{"id": str(i), "admissionCycle": cycle, "name": "W" * 50 if i == 0 else f"Student {i}",
                 "grades": {}, "pickedCodes": []} for i in range(12)]
    page.add_init_script(f"""
        localStorage.setItem("jupas-staging-lang", "en");
        localStorage.setItem("{key}", {json.dumps(json.dumps(profiles))});
    """)
    page.goto(base + "/?p=JS4501", wait_until="domcontentloaded")
    expect(page.locator(".detail-header .eyebrow")).to_contain_text("JS4501")
    header = page.locator(".app-topbar")
    expect(header.locator(".app-brand-year")).to_have_text(str(cycle))
    page.evaluate("document.fonts.ready")
    for width in (320, 360, 390, 412):
        page.set_viewport_size({"width": width, "height": 568})
        widths = header.evaluate("""bar => {
            const rect = s => bar.querySelector(s).getBoundingClientRect();
            const brand = rect('.app-brand-name'), profile = rect('.profile-chip-button');
            const about = rect('a.topbar-icon'), settings = rect('.settings-icon');
            return [profile.left - brand.right, about.left - profile.right,
                    settings.left - about.right, rect('.profile-chip-name').width];
        }""")
        assert min(widths) > 0, (cycle, width, widths)
    page.set_viewport_size({"width": 320, "height": 568})
    header.locator(".profile-chip-button").tap()
    menu = header.locator(".profile-chip-menu")
    expect(menu).to_be_visible()
    assert menu.evaluate("""element => {
        const r = element.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
            && element.scrollWidth <= element.clientWidth + 1;
    }""")
    menu.get_by_role("menuitem", name="Student 11", exact=True).tap()
    expect(header.locator(".profile-chip-name")).to_have_text("Student 11")
    assert not page.page_errors(), page.page_errors()
    page.close()
    print(f"Checked {cycle} mobile header spacing, long profile names and touch selection.")


def check_shared_plan(browser, base, cycle, width):
    """Open and save a synthetic advisor link encoded by the upstream 2026 build."""
    link = (ROOT / "scripts/fixtures/2026-advisor-link.txt").read_text().strip()
    page = browser.new_page(viewport={"width": width, "height": 860})
    # A ninth profile used to disappear on the next visit.
    own = [{"id": f"local-{n}", "name": f"Saved {n}", "admissionCycle": cycle,
            "pickedCodes": ["JS4501"], "grades": {"English Language": "5"}}
           for n in range(8 if width >= 921 else 1)]
    suffix = "" if cycle == 2026 else f"-{cycle}"
    key = "jupas-staging-profiles" + suffix
    saved = f"JSON.parse(localStorage.getItem('{key}'))"
    page.add_init_script(f"""
        if (!localStorage.getItem('{key}')) {{
            localStorage.setItem('jupas-staging-lang', 'en');
            localStorage.setItem('{key}', {json.dumps(json.dumps(own))});
        }}
    """)
    page.goto(base + "/#" + link, wait_until="domcontentloaded")
    notice = page.locator(".plan-notice")
    if cycle == 2027:
        expect(notice).to_contain_text("A1 · JS2020")
        expect(notice).to_contain_text("2026")
        expect(notice.get_by_role("button", name="Clear unavailable choices")).to_have_count(0)
        notice.get_by_role("button", name="Dismiss").click()
    else:
        expect(notice).to_have_count(0)
    save = page.get_by_role("button", name="Save as my profile", exact=True)
    expect(save).to_be_visible()
    assert page.evaluate(saved) == own
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    save.click()
    dialog = page.get_by_role("dialog")
    expect(dialog.get_by_role("textbox")).to_have_value("陳同學")
    dialog.locator('button[type="submit"]').click()
    page.wait_for_function(saved + f".length === {len(own) + 1}")
    *existing, imported = page.evaluate(saved)
    assert existing == own
    assert imported["admissionCycle"] == cycle
    assert imported["pickedCodes"] == ["JS2020", None, "JSSU40", "JS4502"]
    assert imported["retakenSubjects"] == ["Health Care Practice", "Mathematics Extended Part (Module 2)"]
    assert imported["grades"]["Health Care Practice"] == "Attained with Distinction (I)"
    assert imported["grades"][imported["grades"]["cat-c:subject"]] == "N1"
    page.goto(base + "/?p=JS4501", wait_until="domcontentloaded")
    expect(page.locator(".detail-panel .detail-header .eyebrow")).to_contain_text("JS4501")
    assert page.evaluate(saved) == [*own, imported]
    assert page.evaluate(f"localStorage.getItem('jupas-staging-active-profile-id{suffix}')") == imported["id"]
    assert not page.page_errors(), page.page_errors()
    page.close()
    print(f"Checked a 2026 advisor link and saved a separate {cycle} profile at {width}px.")


def open_empty_profile(page, base, cycle, language):
    # The shell can paint before the initial effect persists the empty profile.
    # Wait for its last write so it cannot replace the first test's grades.
    suffix = "" if cycle == 2026 else f"-{cycle}"
    page.add_init_script(f"localStorage.setItem('jupas-staging-lang', {json.dumps(language)})")
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_function(f"!!localStorage.getItem('jupas-staging-active-profile-id{suffix}')")
    return "jupas-staging-profiles" + suffix


def check_entry_examples(browser, base, cycle):
    """Exercise the compiled worker and saved grade pointers through programme links."""
    page = browser.new_page(viewport={"width": 390, "height": 860})
    key = open_empty_profile(page, base, cycle, "en")
    detail = page.locator(".detail-panel")
    japanese = "Japanese: Japanese-Language Proficiency Test"
    module = "Mathematics Extended Part (Module 1)"
    maths = "Mathematics (Compulsory Part)"
    csd = "Citizenship and Social Development"
    cores = {"Chinese Language": "3", "English Language": "3", maths: "3", csd: "A"}

    def check(code, grades, eligible, score=None):
        profile = {"id": "default", "name": "Entry", "admissionCycle": cycle, "pickedCodes": [], "grades": grades}
        page.evaluate(f"value => localStorage.setItem('{key}', value)", json.dumps([profile]))
        page.goto(base + "/?p=" + code, wait_until="domcontentloaded")
        expect(detail.locator(".detail-header .eyebrow")).to_contain_text(code)
        expect(detail.locator(".detail-badges .status." + ("pass" if eligible else "fail"))).to_be_visible()
        if score is not None:
            expect(detail.locator(".score-context-score strong")).to_have_text(score)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

    electives = {"elective-1:subject": "History", "History": "2", "elective-2:subject": "Biology", "Biology": "2"}
    check("JS7225", {**cores, **electives, maths: "2"}, False)
    check("JS7225", {**cores, **electives}, True)
    # No Maths or CSD. A third graded elective completes this diploma route.
    diploma = {"Chinese Language": "2", "English Language": "2", **electives}
    check("JS8507", diploma, False)
    check("JS8507", {**diploma, "elective-3:subject": "Physics", "Physics": "2"}, True, "12.00")
    language = {"cat-c:subject": japanese, japanese: "N1"}
    check("JS4408", {**cores, **language, "m12:module": module, module: "5"}, False)
    check("JS4408", {**cores, **language, "elective-1:subject": "Biology", "Biology": "3"}, True)
    # CUHK Medicine uses a maximum of 6 language points. With 34 from the
    # other five subjects, the score threshold separates N1 and N2.
    gps = {"Chinese Language": "5**", "English Language": "5**", maths: "5**", csd: "A",
           "elective-1:subject": "Biology", "Biology": "5**", "elective-2:subject": "Chemistry",
           "Chemistry": "5*", **language}
    check("JS4502", gps, True, "40.00")
    check("JS4502", {**gps, japanese: "N2"}, False, "39.00")
    # Only the best of the academic and Applied Learning results gets ×1.5.
    for code, subject, apl in (("JS8007", "Economics", "AI in Business"),
                               ("JS8013", "History", "Child Care and Development")):
        check(code, {**cores, "elective-1:subject": subject, subject: "3",
                     "cat-b:subject": apl, apl: "Attained with Distinction (II)"}, True, "18.00")
    # HKU footnote a caps the two subjects before the sixth-subject bonus.
    check("JS6418", {**language, "Chinese Language": "4", "English Language": "4", maths: "4",
                     csd: "A", "elective-1:subject": "Biology", "Biology": "3",
                     "m12:module": module, module: "5"}, True, "23.50")
    if cycle == 2026:
        # The HKUST median and the score include the same rounded bonus.
        boundary = {"Chinese Language": "4", "English Language": "5", maths: "5**", csd: "A"}
        for index, (subject, grade) in enumerate([("History", "3"), ("Music", "2"), ("Physics", "5**"),
                                                  ("Tourism and Hospitality Studies", "5**")], 1):
            boundary.update({f"elective-{index}:subject": subject, subject: grade})
        check("JS5118", boundary, True, "43.13")
    # Combinations across sittings are retained, with an explicit warning
    # for simultaneous results the HKMU calculator refuses.
    page.set_viewport_size({"width": 1370, "height": 900})
    combined = "Combined Science: Biology + Chemistry"
    check("JS9009", {**cores, "elective-1:subject": combined, combined: "4",
                     "elective-2:subject": "Physics", "Physics": "4"}, True)
    alert = page.locator(".science-overlap")
    expect(alert).to_have_count(0)
    second = page.get_by_label("Elective 2 subject", exact=True)
    for subject in ("Biology", "Chemistry", "Integrated Science", "Combined Science: Biology + Physics"):
        second.select_option(value=subject)
        expect(alert).to_contain_text("HKMU")
        expect(alert).to_be_visible()
    second.select_option(value="Physics")
    expect(alert).to_have_count(0)
    assert not page.page_errors(), page.page_errors()
    page.close()
    print(f"Checked saved {cycle} grades, alternative routes and Medicine scores at the cutoff.")


class SilentHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def handle(self):
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError):
            # Playwright navigated away during a background asset download.
            pass


@contextmanager
def serve(site):
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(SilentHandler, directory=site)) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()
