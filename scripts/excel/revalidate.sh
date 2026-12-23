#!/usr/bin/env bash
# Keep the historical 2026 full-workbook check separate from the 2027 generator.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build
node scripts/excel/oracle.mjs
"$HOME/miniconda3/envs/jupascal/bin/python" scripts/excel/validate.py --rebuild "$@"
