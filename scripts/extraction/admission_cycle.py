"""Settings for the upcoming data refresh. The deployed cycle stays in package.json."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = json.loads(Path(__file__).with_name("cycle_2027.json").read_text(encoding="utf-8"))
ENTRY = CONFIG["admissionYear"]
BENCHMARK = CONFIG["benchmarkYear"]
if CONFIG["eligibilityYear"] != ENTRY or BENCHMARK >= ENTRY or CONFIG["defaultScoringYear"] != BENCHMARK:
    raise ValueError("Check the eligibility, benchmark and default formula years in the cycle configuration")

LIVE_STAGE = ROOT / "build" / f"jupas-{ENTRY}"
OFFLINE_STAGE = LIVE_STAGE.with_name(LIVE_STAGE.name + "-offline")
STAGE = OFFLINE_STAGE if os.environ.get("JUPAS_OFFLINE") == "1" else LIVE_STAGE
BASELINE = ROOT / "data" / "processed" / f"JUPAS_{BENCHMARK}_Unified_Data.json"
REFERENCE = ROOT / f"Reference({ENTRY})"
PAGES = CONFIG["publicationPages"]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, content):
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)
