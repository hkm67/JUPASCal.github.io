# 2027 admission cycle work plan

This is the handoff for two independent release candidates. Keep the website on 2026 entry until the new cycle passes the checks below. A routine push to upstream main deploys the site and requires the owner's explicit approval. Follow [versioning](../../VERSIONING.md) when a release is actually cut.

## Status on 23 December 2026 in Hong Kong

The 2026 patch is local. The separate 2027 review is reproducible from public references.
No publication, version bump or cycle switch has been made.

| Check | Current result | Remaining decision |
|---|---|---|
| 2026 master data | Only JS4525 and JS4725 changed. Eight boundary tests pass. | Check the 154 advisory items. The counts match the baseline and both runs report zero errors. |
| 2026 web | Production build, desktop and mobile links, refresh, Back and saved picks pass. | Review the tie rules below before release. |
| 2026 workbook | JS5101 now requires a sixth subject worth at least 3 base points. JS3004 and JS4601 match the web scoring cases. JS1050–JS1053 assign separate weighted electives. All 11 targeted LibreOffice checks passed. | Check the full workbook separately, including bonus ties and non-standard inputs. |
| 2027 roster | 432 records and 417 continuing codes with offer and application history. 15 additions and 5 removals. | Review name changes, shared intakes and programmes awaiting approval. |
| Historical statistics | 418 score records. 413 exact matches, including 60 recalculated comparisons. The other 19 current codes have no direct match. | Verify the scoring basis of the 353 historical comparisons. Never transfer scores by similar titles. |
| Programme rules | CityUHK, CUHK, HKU and PolyU rule extractions are staged. EdUHK revised figures are preserved separately. | Resolve three CUHK differences, verify PolyU programme minima and compare against independent examples. Finish the remaining institutions' rules and interviews. |

## Open the 2027 preview

Run `npm run build:2027` and open `build/preview-2027/index.html` directly.
The single HTML file includes the reviewed catalogue, grade editor and academic
scorer. It works offline. Switch between English and Traditional Chinese in the
header. Original institutional text stays in English. The production build does
not include the preview.

- Search by JUPAS code, institution or either name. Filters show new codes,
  missing scores, calculator discrepancies and programmes with a working scorer.
- CityUHK supports single-sitting academic estimates for 60 programmes. Load
  an example or edit grades. The review uses 2027 rules with 2026 admissions
  statistics where available. Unsupported inputs can return an empty result with
  an explanation. Review interviews and special qualifications separately.
- For the other 372 programmes, the preview shows official information and
  leaves scoring disabled. Resolve formula changes and additional rules before
  enabling each group. CUHK is next, starting with JS4361, JS4472 and JS4898.
- `npm run audit:cityu2027` checks 213 examples and compares 1,000 seeded grade
  sets per programme against an independent search over possible groups of five.
  Both use the same source tables. This cannot detect every transcription error.
- `npm run test:preview2027` exercises the built file in offline Chromium on
  desktop and mobile. It includes an input edit that changes eligibility,
  a programme with no history, both EdUHK score bases and the CUHK threshold.

## 2026 verification

| Command | Seeds × profiles | Pairs at 422 programmes |
|---|---:|---:|
| `npm run verify:quick` | 1 × 1,000 | 422,000 |
| `npm run verify:standard` | 10 × 5,000 | 21,100,000 |
| `npm run verify:release` | 20 × 20,000 | 168,800,000 |

The last suite is reserved for a release candidate. Each worker checks original
and reversed grade order and counts each pair once. Parallelism defaults to at
most eight workers. Set `JUPAS_WORKERS` to override it. A missing eligibility
outcome for any programme, calculation failure or order difference fails the suite.

The standard suite allocates 30% to general profiles, 20% to thresholds, 15%
each to high grades and ties, and 10% each to retakes and uncommon subjects.
These are sample categories, not estimates of the applicant population.
Repeated inputs are counted separately from distinct grade and retake sets.
The first run contained 29,380 distinct profiles. Broadening subjects and grades
raised that to 46,315. Of 50,000 samples, 2,759 met JS4502's requirements.

After the standard suite, run `npm run verify:report`. It reads the last
standard summary and reruns the focused tests. Inspect
`build/verification/coverage.md`, `boundaries.json` and `weights.json` in the
same directory. Rerun the standard suite when the data or scorer changes.

- 2,968 systematic cases check 424 routes. Each uses one valid pair of electives
  at the minima, then lowers each grade independently. 29 hand-written examples
  check selected rules against source material for seven programmes.
- JS1202's legacy Combined Science substitutions differ between routes. The
  source evidence is inconclusive. The report records the behaviour separately.
- The weight checks observe actual contributions for 2,508 of 2,533 listed
  subject weights and at least one contribution for each of 54 best-of pools.
  The remaining entries include 13 HKUST values with slot-specific formulas,
  six languages excluded from JS6602 scoring and six JS3160 Applied Learning
  names outside the subject registry. An unobserved entry requires review
  before inferring a calculation defect.
- To reproduce an individual run, use
  `npm run audit:profiles -- 5000 17 --stratified --check-order` with its seed.
  Omitting `--stratified` preserves the earlier generator for replay.

## Patch checks

Run from the application root. The Excel test needs the local template and LibreOffice. It recalculates isolated copies of the affected rows.
The source checks use the existing jupascal environment.

```bash
npm run build
npm run audit:cuhk
npm run test:verification
npm run verify:standard
npm run verify:report
npm run audit:workbook
npm run audit:2027
npm run review:2027
```

For the browser check, serve `dist/` locally and run
`~/miniconda3/envs/jupascal/bin/python scripts/test_programme_links.py http://127.0.0.1:PORT`
with that server's port. The annual review writes to `build/jupas-2027-offline/`.
The app's active paths come from `package.json` and `scripts/utils/runtime_data.mjs`.
The field names, language strings, analytics and SEO copy still assume 2026 entry.

The order audit reverses grade input order and checks totals and eligibility.
For equal weighted contributions, the app preserves a qualifying sixth subject
for PolyU and the greater unused bonus base for HKUST. With a CUHK weight cap,
the greater contribution wins a tie between equal multipliers.
For HKU retakes, equal candidates follow canonical subject order before deductions.
These are implementation choices pending comparison with institutional calculators.
The profile audit verifies internal consistency and cannot establish that the
underlying institutional rules are correct.

## Parallel work

| Area | Deliverable | Acceptance check |
|---|---|---|
| 2026 corrections | CUHK eligibility, mobile programme links, HKUST workbook bonus | Regression tests for the affected profiles, direct links and bonus boundary. Compare regenerated 2026 data to the pre-update snapshot. |
| Annual tooling | Cycle settings, reproducible inputs, source comparisons and validation | Rerun offline from archived inputs. Fail on missing or conflicting records. Preserve both raw and recalculated benchmarks. |
| 2027 admissions | JUPAS details and offer history, institutional rules and historical statistics | Reconcile all roster codes, identify changes and record missing evidence. Start with CityUHK and CUHK, then HKU, EdUHK and PolyU. |
| QA | Production build, existing audits, eligibility boundaries and synthetic students | Distinguish internal invariants from comparisons with external calculators. Investigate each unexplained difference. |

## Integration order

1. **2026 patch candidate**. Reproduce the current data, preserve the original, verify the regression fixes independently, and run the build and audits. Keep the next cycle out of the deployed files.
2. **2027 source review**. Follow the [source check](JUPAS_2027_SOURCE_CHECK.md). Keep removed codes in history. Check renamed programmes manually before transferring any historical results. Missing history stays missing.
3. **Calculation review**. For each institution, reconcile the score year, formula year and current eligibility. Check compulsory subjects, best-of pools, bonuses, M1/M2, ApL, other languages, repeaters, alternative requirements and flexible admission. Record interviews separately. Verify against official examples, including borderline grades.
4. **2027 application candidate**. After reviewing all ten groups, generate the unified application data and details. Migrate TypeScript and Python field names together. Update the bilingual UI, sharing, analysis distributions, workbook, SEO and deployment assets. Test desktop and mobile. Compare Excel with the web scorer for the supported inputs.
5. **Release and maintenance**. Review the local preview and changelog with the owner. On approval cut the annual minor release, including the admission cycle. Recheck official publications for revised figures, intake, interview schedules and programme changes. Review differences before publishing.

## Recovery

The starting application revision is `bf2c668`. The local snapshot under
`Archives/data-snapshots/2026-12-23-pre-2027-bf2c668/` contains the prior dataset,
source archive and checksums. It is excluded from Git. The same tracked inputs
can be recovered with `git archive bf2c668`. Do not publish the workspace's
private archives or put them into the application.
