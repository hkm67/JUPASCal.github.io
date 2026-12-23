# 2027 entry source check

Collected on 23 December 2026 Hong Kong time. The application remains on 2026 entry.
See the [rollover plan](ROLLOVER_2027.md) for work remaining before release.

## Reproduce the review offline

Run from the application root using the existing jupascal environment.

```bash
npm run audit:2027
npm run review:2027
```

The second command verifies the public input checksums in
`Reference(2027)/JUPAS/checksums.json`, reads the previous cycle's archived feeds
and unified data, and rebuilds the review in `build/jupas-2027-offline/`.
Compare `REVIEW.md` and `review.json` with a live collection before replacing the snapshot.
The JSON records the benchmark cohort, proposed scoring year, eligibility year,
original and revised statistics, joint intake groups and fields that changed.
Keep `published_scores_2026.json` for the historical roster including removed codes.
`calculators.json` holds the HKU and PolyU details. CUHK handbook rows and the
differences with its calculator appear in `CUHK_2027_requirements.json`.
The final step writes `catalogue_2027.json` for the isolated local preview.
A programme without a dedicated scorer only shows source data. The CUHK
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
the live collection and replaces the public JUPAS snapshot. Rerun both offline
commands and inspect the resulting Git diff. The deployed dataset is separate.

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

## Checks before integrating the next cycle

- Confirm programme continuity for renamed and restructured courses. For instance,
  [PolyU's requirements table](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-scheme-programme-requirements)
  references JS3011 under JS3923. The extractor never transfers a score between codes.
- [HKU](https://admissions.hku.hk/apply/jupas/score-calculator) matched 60/60 codes.
  [PolyU's dedicated calculator](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-score-calculator)
  matched 47/47 with weight tables. The old landing page now returns only banner settings.
  [CUHK's calculator](https://admission.cuhk.edu.hk/application/jupas/programme-specific-requirements-and-score-calculator/)
  matched 72/73. The checker saved [JS4472 Robotics](https://www.jupas.edu.hk/en/programme/cuhk/JS4472/)
  in `missing_feed_details.json`. The [2027 handbook](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf#page=7)
  covers all 73. Confirm JS4472 and the weighting differences for JS4361 and JS4898 before release.
- Compare [HKU](https://admissions.hku.hk/apply/jupas/score-calculator) JS6274 and
  JS6298 and [PolyU](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-score-calculator)
  JS3240 against official examples. JS6298 also raises the English minimum from
  3 to 4. The PolyU feed only gives institution-wide minima.
- [CityUHK](https://www.cityu.edu.hk/admo/explore/teachers-corner) recalculates all
  58 historical benchmarks using the new formula year.
  [EdUHK](https://www.jupas.edu.hk/f/page/13822/EdUHK_2026.pdf) supplies revised
  lower quartiles and medians for JS8012 (26.5 and 27.5) and JS8702 (26.4 and 26.6).
  The review preserves their original figures and both sets of weightings.
  The other 353 matches use a provisional 2026 scoring basis.
- Check interview, special-subject, alternative entry and retake rules. Review
  changed notes and renamed programmes before accepting score comparisons.
  A match on the programme code alone cannot establish comparability.
- Keep the 2026 extraction commands on their original inputs. Several use cached
  files or fixed years. For example, the old HKU scraper can combine a current API
  response with an older local PDF and still exit successfully.
- Adapt the unifier, calculator, labels, validations, SEO output and deployment
  file paths together before switching the app cycle. Rebuild from the archived
  inputs and compare representative calculations with official sources.
