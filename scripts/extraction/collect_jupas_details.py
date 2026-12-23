"""Fetch each listed page once for programme details and band history, with resumable caching."""
import argparse
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

import requests
from bs4 import BeautifulSoup

from admission_cycle import BASELINE, BENCHMARK, ENTRY, STAGE, read, write
from jupas_detail_scrap import BASE_URL, INSTITUTION_LABEL, parse_programme

KEYS = {name: key for key, name in INSTITUTION_LABEL.items()}
LOCAL = threading.local()


def download(code, entry, cache, refresh):
    key = KEYS[entry["institution"]]
    if not re.fullmatch(r"JS[A-Z0-9]{4}", code) or entry["url"].rstrip("/") != f"{BASE_URL}/en/programme/{key}/{code}":
        raise ValueError(f"Invalid listing for {code}")
    path = cache / f"{code}.html"
    if path.exists() and not refresh:
        return
    if not hasattr(LOCAL, "session"):
        LOCAL.session = requests.Session()
    for attempt in range(4):
        time.sleep(1 if not attempt else 2 ** attempt)
        try:
            response = LOCAL.session.get(entry["url"].rstrip("/") + "/", timeout=(6, 20))
            if response.status_code == 429:
                retry = response.headers.get("Retry-After", "")
                time.sleep(int(retry) if retry.isdigit() else 30)
            response.raise_for_status()
            html = response.content.decode("utf-8")
            if code not in html or "strokeBar_title" not in html:
                raise ValueError(f"Unexpected detail page for {code}")
            path.with_suffix(".tmp").write_text(html, encoding="utf-8")
            path.with_suffix(".tmp").replace(path)
            return
        except (requests.RequestException, ValueError):
            if attempt == 3:
                raise


def fetch_all(roster, cache, refresh):
    cache.mkdir(parents=True, exist_ok=True)
    failures = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        pending = {pool.submit(download, code, entry, cache, refresh): code for code, entry in roster.items()}
        for i, future in enumerate(as_completed(pending), 1):
            if future.exception():
                failures.append(pending[future])
                print(pending[future], future.exception(), flush=True)
            if i % 25 == 0 or i == len(roster):
                print(f"{i}/{len(roster)} pages checked", flush=True)
    if failures:
        raise SystemExit(f"Rerun to retry missing pages: {failures}")


def statistics(soup, code):
    history = {}
    for table in soup.select("table.statistic-table"):
        title = table.find_previous("p", class_="section_header")
        label = title.get_text(" ", strip=True).split(" Statistics")[0] if title else ""
        if label not in ("Application", "Offer") or label in history:
            raise ValueError(f"{code}: unexpected statistics table {label!r}")
        rows = [[td.get_text(strip=True) for td in tr.select("th, td")] for tr in table.select("tr")]
        if not rows or rows[0] != ["Year", "Band A", "Band B", "Band C", "Band D", "Band E", "Total"]:
            raise ValueError(f"{code}: unexpected {label} header")
        years = {}
        for row in rows[1:]:
            if len(row) != 7 or not all(v.isdigit() for v in row):
                raise ValueError(f"{code}: invalid {label} row {row}")
            year, *bands, total = map(int, row)
            if year > BENCHMARK or str(year) in years or sum(bands) != total:
                raise ValueError(f"{code}: inconsistent {label} figures {row}")
            years[str(year)] = dict(zip("ABCDE", bands), total=total)
        history[label] = years
    if history and (len(history) != 2 or history["Application"].keys() != history["Offer"].keys()):
        raise ValueError(f"{code}: incomplete statistics")
    return history


def parse_detail(html, code, entry, timestamp):
    soup = BeautifulSoup(html, "html.parser")
    marker = soup.select_one("article .programCode_block")
    if not marker or marker.get_text(strip=True) != code or str(ENTRY) not in html:
        raise ValueError(f"{code}: wrong programme page")
    item = parse_programme(html, code, KEYS[entry["institution"]], entry)
    item["scraped_at"] = datetime.fromtimestamp(timestamp, timezone.utc).isoformat()
    item["statistics"] = statistics(soup, code)
    return item


def collect(roster, cache):
    if not roster:
        raise ValueError("Empty roster")
    old = {p["jupas_code"] for p in read(BASELINE)}
    records, issues = {}, []
    for code, entry in roster.items():
        path = cache / f"{code}.html"
        try:
            rec = parse_detail(path.read_text(encoding="utf-8"), code, entry, path.stat().st_mtime)
        except (ValueError, FileNotFoundError) as error:
            issues.append(str(error))
            continue
        if not rec["requirements"]["programme_core"]:
            issues.append(f"{code}: missing entrance requirements")
        if code in old and str(BENCHMARK) not in rec["statistics"].get("Offer", {}):
            issues.append(f"{code}: missing {BENCHMARK} offer history")
        if rec["quota"] is not None and rec["quota"] > 3000:
            issues.append(f"{code}: check intake {rec['quota_raw_text']}")
        records[code] = rec
    if issues:
        raise ValueError("\n".join(issues))
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--refresh", action="store_true", help="Fetch every page again")
    mode.add_argument("--offline", action="store_true", help="Read only the page cache")
    args = parser.parse_args()
    roster = read(STAGE / "roster.json")
    cache = STAGE / "pages"
    if not args.offline:
        fetch_all(roster, cache, args.refresh)
    records = collect(roster, cache)
    write(STAGE / f"details_{ENTRY}.json", records)
    count = sum(str(BENCHMARK) in p["statistics"].get("Offer", {}) for p in records.values())
    print(f"{len(records)} details, {count} with {BENCHMARK} offer history")


if __name__ == "__main__":
    main()
