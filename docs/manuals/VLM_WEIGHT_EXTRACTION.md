# VLM Weight Extraction (CUHK booklet) — annual workflow

**When to use this:** extracting or re-verifying CUHK per-programme subject
weightings each cycle, and any time you need to decide which programmes genuinely
changed their scoring formula year-over-year.

## Why we read the PDF as an image, not as text

CUHK's authoritative weightings live in the annual booklet
**`Useful-Information-for-JUPAS-Applicants-<YEAR>.pdf`** — a wide, colour-banded,
multi-row table (see `Reference(2026)/CUHK/`; prior years under `Archives/.../CUHK/`).

The PDF **text** parser (`scripts/extraction/cuhk_pdf_req_extract.py` →
`CUHK_PDF_<YEAR>_Requirements.json`) is **not reliable** for the weighting column.
Cells wrap across lines and the columns misalign, so a weighting cell that actually
reads `English (x 1.3)` frequently comes out as `"--"` (empty). This silent dropping
caused two classes of error in 2026:

- **False positives** — programmes that looked like they gained a new 2026 weighting
  but were unchanged (the 2025 text parser dropped the weight). Confirmed for
  **JS4801** (Eng ×1.3), **JS4550** (Eng/Bio/Chem ×1.5), **JS4719** (Maths ×2, M1/M2 ×2),
  and ~15 others.
- **Hidden real changes** — when both years' text dropped, the diff saw nothing.

CUHK's coded **API `weight` field** (`CUHK_2026_Data.json`) is cleaner but can be
**stale**: for **JS4903** the API still returned `AENGL:2` while the 2026 booklet had
already **removed** the English ×2 weighting. So the **booklet image is the source of
truth**; the API is only a cross-check.

**A vision model (VLM) reading the rendered page transcribes the table cleanly.**
That is what this workflow does.

## Workflow

### 1. Render code+weighting strips
`scripts/extraction/cuhk_vlm_render.py` renders each booklet page and crops it to
just the **JUPAS Code + Programme** (left) and **No. of Subject to be Considered +
Specific Subject Weighting / Remarks** (right) columns — dropping the middle
requirement columns makes the weighting text much larger/legible.

```bash
PY=~/miniconda3/envs/jupascal/bin/python
$PY scripts/extraction/cuhk_vlm_render.py \
    --pdf "Reference(2026)/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf" \
    --tag y26 --out /tmp/cuhk_strips
# and the prior-year booklet for the diff:
$PY scripts/extraction/cuhk_vlm_render.py \
    --pdf "Archives/.../CUHK/Useful-Information-for-JUPAS-Applicants-2025.pdf" \
    --tag y25 --out /tmp/cuhk_strips
```
Needs `pdftoppm` (poppler-utils) + Pillow + pypdf.

### 2. Transcribe each strip with a VLM
Read every `*_pNN.png` strip and transcribe, per programme row, **verbatim**:
`code`, `formula` (the "No. of Subject to be Considered" text), and `weighting`
(the full "Specific Subject Weighting / Remarks" cell, every bullet + any
"must be included" note). Empty / "--" → `weighting: ""`.

Rules that matter:
- **Never guess a multiplier.** Zoom (crop + upscale with PIL) until legible, or mark UNREADABLE.
- Ignore faculty header rows and any row without a `JS####` code.
- Some programmes are **cross-listed** under two faculties (e.g. JS4725, JS4264,
  JS4750) and appear on two pages — dedupe by code; the values should agree.

This is well-suited to a **fan-out of subagents** (one per ~5 pages) returning a
strict JSON array. That was how the 2026 pass was done. Save the merged result as
`Reference(2026)/CUHK/vlm_extract/cuhk_weights_vlm_<YEAR>.json`.

### 3. Diff + cross-check
Canonicalise each `weighting` into an **order-insensitive set of
(subject-group, multiplier)** plus a normalised "must be included" signature, then
diff 2025 vs 2026. Reordering of a pool (CUHK re-alphabetises subject lists most
years) must **not** count as a change.

Then **cross-check the 2026 side against the API multipliers** and hand-verify any
disagreement by re-reading that row in the booklet — this is what caught the stale
JS4903 API value. Treat the booklet as authoritative.

### 4. Apply
Feed the verified per-year structured weights into `unify_2026_data.py` for the CUHK
branch **instead of** copying the 2026 weights into the 2025 fields. See the warning
below.

## ⚠️ Do NOT copy 2026 weights into the 2025 fields

Historically the CUHK branch of `unify_2026_data.py` did:

```python
obj["subject_weights_2025"] = obj["subject_weights_2026"].copy()   # DANGEROUS
obj["best_of_weights_2025"] = obj["best_of_weights_2026"].copy()
```

because there was no clean structured 2025 source. This silently assumes
**2025 weighting == 2026 weighting**. It is harmless for the ~65 programmes that did
not change, but for the ones that did it:
- scores the "2025-logic" number with the **2026** weighting and then compares it to
  the genuine **2025** admission benchmark → distorted odds (this is the JS4725 bug a
  student reported: scored with ×1.5, compared to an un-weighted median of 27.5);
- blinds `compute_year_changes` (it compares 2026-vs-2026, sees nothing, so no
  "Weighting changed" pill).

The VLM extraction gives us the real 2025 weights, so the 2025 fields must be built
from them, not copied. Keep the Year Labeling Rule intact: 2025 logic for scoring vs
2025 benchmarks; 2026 requirements for eligibility.

## CUHK changes for 2026 entry

| Code | 2025 calculation | 2026 calculation |
| --- | --- | --- |
| JS4725 Biotechnology, Entrepreneurship and Healthcare Management | Best five at ordinary weight | Include Biology or Chemistry. Give the best two of English, Biology and Chemistry ×1.5. |
| JS4903 Bachelor of Laws | Include Chinese, English and Mathematics. Give English ×2. | Include English plus the best four others, all at ordinary weight. |
| JS4100 Public Humanities | Ordinary weight | Chinese and English ×1.5 |
| JS4109 Religious Studies | Ordinary weight | English ×1.25 |
| JS4070 Linguistics | Ordinary weight | English ×1.2 |

JS4898 Diplomacy and International Studies first appears for 2026 entry.

**JS4428 Financial Technology** has the same multipliers in both
[2025](../../Reference%282026%29/CUHK/af_2025_CUHK.pdf#page=3) and
[2026](https://www.jupas.edu.hk/f/page/13821/CUHK_2026.pdf#page=3).
The source tables assign ×1.25 to Chinese and English, ×1.75 to Mathematics
and M1 or M2, and ×1.5 to Biology, BAFS, Chemistry, Economics, ICT and
Physics. The earlier reading of ×1.25 for the six electives was wrong.
Check the continuation of the row before interpreting a line break as a
new multiplier.

## How the comparison uses the published results

CUHK [recalculated the 2025 results for JS4725](https://admission.cuhk.edu.hk/application/jupas/programme-specific-requirements-and-score-calculator/)
under the 2026 formula. Use `cuhk_2026_recalculated` with upper quartile
33.75, median 33, lower quartile 32.44 and expected score 32. Use the
same subject rules for the student. This explains why the validator
reports four CUHK changes and the table lists five.

JS4903, JS4070, JS4100 and JS4109 keep the published 2025 results with
the matching 2025 formula. Show the 2026 differences in the programme
detail. An earlier simulation reweighted three representative profiles
per programme. Those profiles do not identify every elective or recover
the ordering of a full cohort. The owner retired that simulation in
July 2026. See the [archived corrections](../../Reference%282026%29/CUHK/cuhk_weight_corrections.json).
