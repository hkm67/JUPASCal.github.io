# Offline JUPAS Cal for 2027 entry

The local build creates `build/2027/2027-JUPAS-Cal.xlsx`. It reads
`data/processed/JUPAS_2027_Unified_Data.json` and its matching `.version`.
The workbook uses ordinary formulas, dropdowns and filters. It works offline
without macros, linked workbooks, browser scripts or data connections.

## Using a copy

Enter grades in the yellow cells on **主頁**. Leave unattempted subjects blank.
A result of U is different from a missing result for some entry rules.

| Cells | Use |
| --- | --- |
| C8–C11 | Chinese, English, compulsory Maths and Citizenship and Social Development (CSD) |
| D12 and C12 | Choose M1 or M2 and enter its grade |
| B15–C18 | Up to four Category A electives and grades |
| B19–C19 and B23–C25 | Up to four Category C languages with separate qualification levels |
| B20–C21 | Up to two Applied Learning (ApL) courses and grades |
| C22 | A previous Liberal Studies result, if applicable |
| D31–D48 | Mark the individual subjects retaken |
| F15, F18 and F21 | Three Band A choices |
| D5, I5 and N12 | Numeric input, inclusion of M1/M2 in the overview and percentage gaps |

Numeric mode reads the right column for DSE grades. Use 0 for U, 6 for `5*`
and 7 for `5**`. M1/M2 uses D13 in this mode. CSD, ApL and other languages
always use the grade dropdown in column C. A repeated subject, an incompatible
level or a retake without a grade blocks visible scores until corrected.
A renamed ApL course can contribute only once.

Pasting can bypass Excel's dropdowns. The workbook checks the exact
grade or subject even if the pasted text contains `*` or `?`. Literal
`5*` and `5**` remain valid DSE grades. Retake flags accept the dropdown
values and pasted `Yes` or `No`. A flag stays with its row when you
change a subject, so recheck column D after each change.

The message in F27–R27 flags overlapping science subjects or more than
four electives. Check the institution's rules on combining sittings.
The message leaves the results in place so you can review the effect
of each subject.

**All in One** uses the first choice by default. Select another code in C8 to
inspect a different programme. It shows both score calculations, contributions
after allocation and subject deductions, any whole-score deduction, the
requirements, selection notices and sources. CSD and Liberal Studies can both
be entered. Each programme awards at most one of them points and may restrict
which exam sittings qualify.

**Reference Score Calculation** and the school tabs allow sorting and
filtering. The comparison score follows the formula attached to the published
2026 benchmark, including an institution's recalculation under 2027 rules.
The entry score uses the 2027 policy. Gaps use the comparison score. A dash in
a benchmark column means no published value. Gaps stay blank for unavailable
benchmarks, incomplete comparison scores or a score of zero.

**Retake 扣分** lists the programme policies. CUHK estimates use the largest
deduction in the stated range. **Offer Statistics** contains the 2026
application and offer counts used for competition ratios. **Offer History**
shows earlier records for the current roster. An earlier year never fills a
missing 2026 result. Band A competition divides Band A applications by Band A
offers and is unavailable if the denominator is zero.

The academic check cannot establish an offer. Review course relevance,
sitting limits and unpublished or discretionary arrangements with the
institution. Interviews and portfolios are shown separately from scores.

## Building and testing

Run from the repository root. The tested authoring runtime is Node 24.19 with
`@oai/artifact-tool`, `jszip` and `xml-js` supplied by the Codex runtime.
`JUPAS_EXCEL_MODULES` can point to another provisioned `node_modules`
directory. Override its Node executable with `JUPAS_EXCEL_NODE`.
The verifier uses a local `soffice` executable, tested with
LibreOffice 26.2. Set `SOFFICE` to the executable path when needed.

Use the repository commands to prepare a download for the website.

```sh
npm run workbook:2027 -- --previews
npm run audit:workbook:2027 -- --all-levels --jobs=3
npm run prepare:workbook:2027
```

The full audit writes `build/2027/verified.json` only after a successful
recalculation and checks that the input files and workbook stayed unchanged.
The site includes a workbook only when the receipt still matches.
`--all-levels` includes every selectable subject and grade pair.

The preparation command copies the verified local file and receipt into
`downloads/2027/` for inclusion in source control. It rechecks the copied
file, publishes nothing and never uses an older packaged copy to approve a
new export. After a clean checkout, the Node-only site build reads the
packaged pair. The local verified copy takes precedence when available.
Use `JUPAS_CYCLE=2027 JUPAS_REQUIRE_WORKBOOK=1 npm run build` to fail
the build when neither copy is current.

For local development, the underlying commands also work directly. A direct
test or a filtered run does not issue a release receipt.

```sh
NODE="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
"$NODE" --max-old-space-size=8192 scripts/excel/build_2027_excel.mjs --previews
"$NODE" scripts/excel/verify_2027_excel.mjs --jobs=3 --seed=2027 --random=96
```

Omit `--previews` for a faster build. Inspections, optional PNGs and test
copies stay in `build/2027-qa/excel/`. The builder replaces the download
after export and packaging. It does not publish it. Rebuild when either the
data or any scoring or eligibility helper changes.

The verifier checks the original file's version, formulas, controls, hidden
sheets, frozen panes, filters and absence of external dependencies. It writes
grades only to disposable copies and forces a LibreOffice recalculation in a
private user profile per worker. For each valid fixture, it compares both
scores, subject contributions, academic eligibility, completeness and gaps
with the TypeScript scorer on every programme. It also checks both programme
lists, the three choices, the individually selected programme and the
unweighted overview. Invalid cases must suppress the visible results.

The first case checks all historical application and offer rows. The suite
includes legacy profiles, targeted rule boundaries, all language/level pairs
and seeded samples. The default sample covers every subject in the current
registry. Student combinations are sampled. Agreement with the app tests
workbook implementation and cannot validate an institution's underlying policy.

For a single diagnostic case use `--only=full --keep`. Use `--random=0`
for just the fixed fixtures, or change `--seed` and `--random` for a wider
sample. The optional `--all-levels` pass packs every individual subject and
grade pair, including every ApL course outcome, into additional profiles.
It verifies the coverage before launching LibreOffice. For example, run
`"$NODE" scripts/excel/verify_2027_excel.mjs --jobs=3 --all-levels --random=0 --seed=202703`.
A failed run preserves its private directory and records mismatches
in `failures.json`. Successful runs remove the copies unless `--keep` is set.

## Changing the model

- `app_2027.mjs` loads the app's TypeScript helpers and canonical subject order.
  `tables_2027.mjs` builds grade and subject lookups from the registry and
  programme policies. The index rows recalculate when grades change.
- `scoring_2027.mjs` compiles one row per distinct policy, including ordered
  weighting pools, caps, compulsory subjects, reservations, bonuses and
  retake rules. `hkust_2027.mjs` tracks the best assignment for each subset
  of three subject positions and the optional bonus using integer cents.
- `eligibility_2027.mjs` checks each elective pool and their union under
  category limits. This enforces distinct subjects for the two possible
  pools. It also checks alternative patterns and programme-wide gates.
- `model_2027.mjs` joins those rows to the comparison data and entry policy.
  `views_2027.mjs` provides bilingual student sheets. `native_2027.mjs`
  finishes the Excel-specific print, filter, dropdown and visibility settings.
  The exported formulas and cached values stay intact during packaging.

When a new rule shape appears, add a targeted fixture and review both the
generator and the TypeScript scorer. Keep the authoring run and verification
on the same revision of the data.
