# 2027 entry source check

The 23 December 2026 snapshot supports a complete local build for 2027 entry.
The default build still serves 2026. See the [rollover guide](ROLLOVER_2027.md)
for both build commands, verification scope and release steps.

## Reproduce the review offline

Run from the application root using the existing jupascal environment.

```bash
npm run check:2027
npm run audit:calculators:2027
```

The first command checks the 18 entries in `Reference(2027)/JUPAS/checksums.json`
and the 32 supplementary files in `Reference(2027)/institution_checksums.json`.
It rebuilds the review in `build/jupas-2027-offline/`, checks the local
candidate files against a fresh build and runs the extractor tests. The
second command replays archived university cases and independent checks.
Compare `REVIEW.md` and `review.json` with a live collection before replacing the snapshot.
The JSON records the benchmark cohort, proposed scoring year, eligibility year,
original and revised statistics, joint intake groups and fields that changed.
Keep `published_scores_2026.json` for the historical roster including removed codes.
`calculators.json` holds the HKU and PolyU details. CUHK handbook rows and the
differences with its calculator appear in `CUHK_2027_requirements.json`.
The review also writes `catalogue_2027.json` for the original single-file
CityUHK prototype. Use `npm run build:2027` for the full calculator. The CUHK
extractor checks the underline under the JS4502 threshold symbol before
recording ≥40. It keeps the original PDF text in `handbook.notes_raw`.
CityUHK's [rules and limitations](../../Reference(2027)/CityU/README.md) are archived separately.

## Refresh public sources

```bash
set -e
PY=~/miniconda3/envs/jupascal/bin/python
"$PY" scripts/extraction/check_2027_sources.py
"$PY" scripts/extraction/check_2027_feeds.py --with-handbook
"$PY" scripts/extraction/collect_jupas_details.py --refresh
npm run review:2027 -- --staged
diff -u build/jupas-2027-offline/REVIEW.md build/jupas-2027/REVIEW.md
```

The live commands use `build/jupas-2027/`. Omit `--refresh` to resume an interrupted download.
Use `--offline` on the detail collector to parse its local HTML cache. The archived
snapshot starts at the parsed detail records and omits the HTML cache.
A failed run may leave earlier outputs. Resolve the failed step before using these files.

The feed check normally exits nonzero on coverage differences. `--with-handbook`
accepts a missing JS4472 only when the archived CUHK handbook supplies its
requirements, formula and weights. The review still flags this discrepancy.
Watch for new editions of the handbook separately. If the CityUHK
publication changes, inspect it, run the score extractor and follow the CityUHK
import instructions above before repeating the staged review.

After reviewing source changes, `npm run review:2027 -- --archive` validates
the live collection and replaces the public JUPAS snapshot. Update the
institution archives separately. After reviewing each source change,
`npm run review:2027 -- --record-institutions` records their new checksums.
Inspect the Git diff and use `npm run data:2027` before repeating the
offline checks. The live website has a separate deployment step.

## What was verified

The [JUPAS listings](https://www.jupas.edu.hk/en/programmes-offered/by-funding-category/)
provided 432 unique bilingual records in `roster.json`. The initial source check samples one
returning programme per group. The collector then checks all 432 detail pages,
including both band tables and their totals for the 417 returning programmes.
67 codes share intake groups. Keep their raw quota text, including the range for JS4502.
The sample URLs and PDF links are in `sources.json`.

The [combined score archive](https://www.jupas.edu.hk/en/page/detail/3667/) ends at
2025. The new source check downloads the separate publications linked below.
The historical score reader checks coverage against the 2026 roster, rejects
conflicting duplicates and checks numeric values and percentile order.
It stores the reported statistics in `published_scores_2026.json`.

| Source | 2027 codes | 2026 scores / 2026 codes | Added codes | Removed codes |
|---|---:|---:|---|---|
| [CityUHK](https://www.jupas.edu.hk/en/page/detail/13806/) | 60 | 58/58 | JS1063, JS1120 | — |
| [CUHK](https://www.jupas.edu.hk/en/page/detail/13821/) | 73 | 70/72 | JS4472 | — |
| [EdUHK](https://www.jupas.edu.hk/en/page/detail/13822/) | 26 | 26/26 | — | — |
| [HKBU](https://www.jupas.edu.hk/en/page/detail/13819/) | 22 | 22/22 | JS2010, JS2030, JS2050 | JS2020, JS2060, JS2610 |
| [HKMU](https://www.jupas.edu.hk/en/page/detail/13826/) | 28 | 28/28 | JS9210 | JS9775 |
| [HKU](https://www.jupas.edu.hk/en/page/detail/13825/) | 60 | 56/57 | JS6133, JS6365, JS6743 | — |
| [HKUST](https://www.jupas.edu.hk/en/page/detail/13824/) | 34 | 33/33 | JS5712 | — |
| [LingnanU](https://www.jupas.edu.hk/en/page/detail/13820/) | 23 | 23/23 | — | — |
| [PolyU](https://www.jupas.edu.hk/en/page/detail/13823/) | 47 | 45/46 | JS3923, JS3997 | JS3011 |
| [SSSDP](https://www.jupas.edu.hk/en/page/detail/3669/) | 59 | 57/57 | JSSU75, JSSY03 | — |
| **Total** | **432** | **418/422** | **15** | **5** |

413 current codes match historical scores directly. The 19 remaining codes include
the 15 additions and four continuing programmes without figures in these tables.
CUHK omits JS4111 and JS4858. HKU JS6236 and PolyU JS3000 indicate unavailable data.
JSSC02 has quartiles only. UOW labels its figures as admission scores without
specifying the statistic, so the staged field is `admission_score`.

## How the calculator uses these sources

- **414 programmes have a benchmark.** The 413 direct matches above gain
  one additional reference from [HKMU's calculator](https://admissions.hkmu.edu.hk/ug/jupas/).
  It gives JSSU75 a median of 17 and a lower quartile of 15. The
  [published table](https://www.jupas.edu.hk/f/page/13826/HKMU_2026.pdf#page=4)
  lists the same degree and results under JS9775. The remaining 18 use
  the entry formula and have no historical comparison. A similar title
  alone never transfers a score. In particular JS3923 keeps its own record
  despite the [PolyU table](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-scheme-programme-requirements)
  also mentioning the retired JS3011.
- **60 comparisons use recalculated scores.** [CityUHK](https://www.cityu.edu.hk/admo/explore/teachers-corner)
  supplies 58 recalculated benchmarks. [EdUHK](https://www.jupas.edu.hk/f/page/13822/EdUHK_2026.pdf)
  gives revised lower quartiles and medians of 26.5 and 27.5 for JS8012
  and 26.4 and 26.6 for JS8702. The other 354 comparisons use 2026 rules.
- **CUHK** still labels its [calculator](https://admission.cuhk.edu.hk/application/jupas/programme-specific-requirements-and-score-calculator/)
  as 2026 and expects an update in March or April 2027. The 72 entries are
  useful for the historical comparison. The [2027 handbook](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf#page=7)
  provides all 73 entry rules, including JS4472 Robotics and the changed
  weightings on JS4361 and JS4898. Recheck the new form when available.
- **HKU and PolyU** have current forms covering all 60 and 47 codes,
  respectively. [HKU](https://admissions.hku.hk/apply/jupas/score-calculator)
  raises the English minimum on JS6298 to 4 and the Chinese multiplier
  on JS6274 to 2. [PolyU's calculator](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-score-calculator)
  moves JS3240 to the best five weighted subjects. The
  [programme checks](JUPAS_2027_CUHK_HKU_POLYU.md) distinguish a numeric
  result from a pass on the two Nursing courses.
- **Other institutions** have separate [rules and evidence](ROLLOVER_2027.md#what-changed).
  The [selection archive](../../Reference%282027%29/Selection/README.md)
  identifies the six cases where invitations or course-specific guidance
  must resolve a discrepancy. Missing announcements are labelled separately.

Keep the previous cycle's scrapers on their archived inputs. Some use fixed
years or cached files. A successful run with mixed-year inputs can silently
pair a current API response with the previous year's handbook.
