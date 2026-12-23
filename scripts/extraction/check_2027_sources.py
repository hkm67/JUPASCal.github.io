"""Check live JUPAS listings, sample details and download the 2026 score publications.

Run from the app root. Outputs are staging inputs only, never consumed by the app.
"""
import json
import re
from datetime import datetime, timezone
from io import BytesIO
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from pypdf import PdfReader
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from jupas_detail_scrap import BASE_URL, INSTITUTION_LABEL, fetch, fetch_listing, parse_programme

from admission_cycle import BASELINE, BENCHMARK, PAGES, STAGE


def score_url(html, institution):
    links = BeautifulSoup(html, "html.parser").select("article a[href]")
    matches = [a["href"] for a in links if re.fullmatch(
        rf"/f/page/{PAGES[institution]}/{institution}_{BENCHMARK}[^/]*\.pdf", a["href"], re.I)]
    if len(matches) != 1:
        raise ValueError(f"{institution}: expected one {BENCHMARK} score PDF, found {matches}")
    return urljoin(BASE_URL, matches[0])


def check_sample(entry, key):
    code = entry["jupas_code"]
    html = fetch(entry["url"].rstrip("/") + "/")
    record = parse_programme(html, code, key, entry)
    if not record["requirements"].get("programme_core"):
        raise ValueError(f"{code}: missing core requirements")
    tables = BeautifulSoup(html, "html.parser").select("table.statistic-table")
    if len(tables) != 2:
        raise ValueError(f"{code}: expected application and offer statistics")
    for table in tables:
        rows = [[td.get_text(strip=True) for td in tr.select("td")] for tr in table.select("tr")]
        if len(rows) < 2 or len(rows[1]) != 7 or rows[1][0] != str(BENCHMARK):
            raise ValueError(f"{code}: expected {BENCHMARK} band statistics")
        *bands, total = map(int, rows[1][1:])
        if sum(bands) != total:
            raise ValueError(f"{code}: inconsistent band totals")
    return entry["url"]


def main():
    old = json.loads(BASELINE.read_text(encoding="utf-8"))
    roster, report, files = {}, {}, {}
    session = requests.Session()
    session.mount("https://", HTTPAdapter(max_retries=Retry(
        total=3, backoff_factor=1, status_forcelist=[429, 500, 502, 503, 504])))
    for key, institution in INSTITUTION_LABEL.items():
        entries = fetch_listing(key)
        if not entries:
            raise ValueError(f"{institution}: empty listing")
        previous = {p["jupas_code"] for p in old if p["institution"] == institution}
        current = set()
        for entry in entries:
            code = entry["jupas_code"]
            if (code in roster or not re.fullmatch(r"JS[A-Z0-9]{4}", code)
                    or not entry["name_en"] or not entry["name_zh"]
                    or entry["url"].rstrip("/") != f"{BASE_URL}/en/programme/{key}/{code}"):
                raise ValueError(f"{institution}: duplicate or malformed entry {entry}")
            roster[code] = {**entry, "institution": institution}
            current.add(code)

        sample = next(e for e in entries if e["jupas_code"] in previous)
        sample_url = check_sample(sample, key)
        landing = f"{BASE_URL}/en/page/detail/{PAGES[institution]}/"
        url = score_url(fetch(landing), institution)
        response = session.get(url, timeout=(8, 40))
        response.raise_for_status()
        data = response.content
        if not data.startswith(b"%PDF-"):
            raise ValueError(f"{url}: not a PDF")
        pdf = PdfReader(BytesIO(data))
        if len(pdf.pages) < 2 or f"{BENCHMARK} JUPAS Admissions Exercise" not in " ".join(
                pdf.pages[0].extract_text().split()):
            raise ValueError(f"{url}: unexpected score publication")
        files[f"{institution}_{BENCHMARK}.pdf"] = data
        report[institution] = dict(previous=len(previous), current=len(current),
                                   added=sorted(current - previous), removed=sorted(previous - current),
                                   sample=sample_url, publication=url, pages=len(pdf.pages))
        print(f"{institution}: {len(current)} listed, +{len(current-previous)} -{len(previous-current)}, "
              f"{len(pdf.pages)} PDF pages", flush=True)

    # Only write after every listing, sample and PDF has passed.
    STAGE.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (STAGE / name).write_bytes(data)
    for name, content in [("roster", roster), ("sources", dict(
            fetched=datetime.now(timezone.utc).isoformat(), institutions=report))]:
        (STAGE / f"{name}.json").write_text(
            json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(roster)} programmes, {len(files)} publications staged in {STAGE}")


if __name__ == "__main__":
    main()
