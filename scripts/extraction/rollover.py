"""Rebuild a review from public references or validate a freshly collected staging directory."""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path

from admission_cycle import BENCHMARK, ENTRY, LIVE_STAGE, OFFLINE_STAGE, PAGES, REFERENCE, ROOT, read, write

ARCHIVE = REFERENCE / "JUPAS"
MANIFEST = ARCHIVE / "checksums.json"
SUPPLEMENTS = REFERENCE / "institution_checksums.json"
HERE = Path(__file__).resolve().parent
# Only these public inputs can enter the archive. Never copy the entire build directory.
FILES = ["sources.json", "roster.json", f"details_{ENTRY}.json", "feed_coverage.json",
         "HKU_feed.json", "PolyU_feed.json", "CUHK_feed.json",
         *(f"{school}_{BENCHMARK}.pdf" for school in PAGES)]
CITY = f"CityUHK_{BENCHMARK}.pdf"
HANDBOOK = REFERENCE / f"CUHK/Useful-Information-for-JUPAS-Applicants-{ENTRY}.pdf"


def references():
    return {name: (REFERENCE / "CityU" if name == CITY else ARCHIVE) / name for name in FILES}


def hashes():
    paths = [*references().values(), HANDBOOK]
    return {str(path.relative_to(REFERENCE)): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}


def institution_hashes():
    """Keep reviewed institution inputs independent of a JUPAS refresh."""
    primary = {*references().values(), HANDBOOK}
    return {
        path.relative_to(REFERENCE).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(REFERENCE.glob("*/*"))
        if path.parent != ARCHIVE and path not in primary and path.is_file()
        and not path.is_symlink() and path.suffix in {".pdf", ".json", ".js"}
    }


def verify_institutions():
    actual, reviewed = institution_hashes(), read(SUPPLEMENTS)
    changed = sorted(name for name in actual.keys() | reviewed.keys() if actual.get(name) != reviewed.get(name))
    if changed:
        raise ValueError("Institution references changed. Review before updating checksums: " + ", ".join(changed))


def restore(dest):
    if hashes() != read(MANIFEST):
        raise ValueError("Reference checksums changed. Check the original sources before updating the snapshot.")
    dest.mkdir(exist_ok=True, parents=True)
    for name, path in references().items():
        shutil.copyfile(path, dest / name)


def archive():
    ARCHIVE.mkdir(exist_ok=True, parents=True)
    for name, path in references().items():
        if name != CITY:  # Already verified against the archived CityUHK PDF by --check.
            shutil.copyfile(LIVE_STAGE / name, path)
    write(MANIFEST, hashes())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--staged", action="store_true", help="Use the new local collection")
    group.add_argument("--archive", action="store_true", help="Validate and replace the public JUPAS snapshot")
    group.add_argument("--record-institutions", action="store_true",
                       help="Record checksums for separately reviewed institution files")
    args = parser.parse_args()
    if args.record_institutions:
        supplements = institution_hashes()
        if not supplements:
            raise ValueError("No institution references found")
        write(SUPPLEMENTS, supplements)
        print(f"Recorded {len(supplements)} institution references in {SUPPLEMENTS}")
        return
    live = args.staged or args.archive
    env = dict(os.environ, JUPAS_OFFLINE="0" if live else "1")
    dest = LIVE_STAGE if live else OFFLINE_STAGE
    if not live:
        restore(dest)
    for script, *options in [
        ("stage_2026_scores.py",),
        ("cityu_2027.py", "--stage", str(dest), "--check"),
        ("stage_cuhk_2027.py",),
        ("stage_calculator_feeds.py",),
        ("review_cycle.py",),
        ("catalogue_2027.py",),
    ]:
        subprocess.run([sys.executable, str(HERE / script), *options], check=True, cwd=ROOT, env=env)
    if args.archive:
        archive()
    print(f"Review only. See {dest / 'REVIEW.md'} and {dest / 'review.json'}")


if __name__ == "__main__":
    main()
