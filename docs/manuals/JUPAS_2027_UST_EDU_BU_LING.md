# 2027 admission rules for HKUST, EdUHK, HKBU and Lingnan

`scripts/extraction/rules_ust_edu_bu_ling.py` joins each university’s
programme list to the archived JUPAS roster and checks core subjects,
elective names and minimum levels. It emits 105 programmes. All use 2027
requirements for eligibility. Each comparison uses the formula behind its
published reference. The entry estimate can use different weights, accepted
courses and language conversions.

## What changed

| Institution | Basis for comparison | 2027 entry |
| --- | --- | --- |
| HKUST | 33 direct 2026 references | JS5712 is new. Its calculator inherits JS5812’s strategy. |
| EdUHK | 24 historical and two recalculated references | JS8012 and JS8702 use the revised figures. JS8687 expands its weighted ApL list. |
| HKBU | 19 direct 2026 means | JS2010, JS2030 and JS2050 lack direct references. JS2060’s mean is shown separately for the two music programmes. |
| Lingnan | 23 historical references | Six programmes change Category A weights. JS7214 gives Business, Management and Law ApL subjects a 1.3 multiplier. |

### HKUST

The [public calculator](https://join.hkust.edu.hk/admissions/jupas) identifies
the **score cohort** as 2026 for 2027 entry. The parser compares its current
strategies with the archived prior version. Two required subjects are followed
by three weighted positions. Four finance programmes compare alternative sets
of positions. The maximum includes the sixth-subject bonus. A missing science
can leave an empty position. An entered ApL result can affect the number of
rows even if it scores zero.

The [admissions table](https://join.hkust.edu.hk/docs/ADMISSIONS%20REQUIREMENTS%20AND%20SCORE%20FORMULAE.pdf)
and the updated calculator give JS5901 Biology, Chemistry and Physics a
multiplier of 2. The previous calculator gave them 1. The parser checks the
exact discrepancy before using the corrected value. For JS5711, the table
and calculator accept Design and Applied Technology as the specified elective.
[JUPAS](https://www.jupas.edu.hk/en/programme/hkust/JS5711) omits it, so the
programme carries a warning.

The independent score check loads only the pinned mathematical strategies
from the archived HKUST JavaScript in offline Chromium. It compares production
totals for both formula years. The fast run covers 61 synthetic profiles.
`--extended` adds 320 seeded profiles and gives 25,908 comparisons across all
34 codes. The profiles respect the eight-subject limit, count extended
Mathematics with Mathematics and exclude incompatible modules and Technology
and Living options. See [HKEAA regulations, section 2.8](https://www.hkeaa.edu.hk/DocLibrary/HKDSE/Exam_Regulations/2027_HKDSE_Regulations_E.pdf#page=5).
This samples scores, including missing prerequisites. Separate tests check
eligibility. The slot audit counts a tie as interchangeable only if both
subjects can trade positions without changing either multiplier.

Use `--legacy --extended` to check the same profiles against the 2026
admissions archive. Across 33 programmes and both formula years this gives
25,146 comparisons. In both cycles the app rounds each contribution,
including each bonus, to cents before comparing the alternatives. The audit allows only `1e-8` points of floating-point
noise. See the [JS5118 median case](JUPAS_2026_BOUNDARY_REVIEW.md#score-conversions-and-shared-weights).
For JS5901 the app follows the [2026 formula table](<../../Reference(2026)/HKUST/ADMISSIONS-REQUIREMENTS-2026.pdf>)
and the [published maximum of 75.86](<../../Reference(2026)/HKUST/ADMISSIONS-SCORES-2025.pdf>).
The audit reports the impact of the science multiplier and checks every
JS5901 score again with the archived calculator’s multiplier of 1.

For JS5101 a student can meet the minimum with one science or mathematics
module. The second science position then contributes zero. A sixth entered
result can still earn the bonus. Attained CSD contributes no points and
does not count towards six entries.

The 2026 spreadsheet groups Urdu A, A+ and A++ in a single menu item.
It uses 7 points for that group. For A++, use the web calculator to
apply the published conversion of 8.5 points.

### EdUHK

The [2026 score publication](https://www.jupas.edu.hk/f/page/13822/EdUHK_2026.pdf)
contains separate historical and revised columns. JS8012’s revised LQ and
median are 26.5 and 27.5. JS8702’s are 26.4 and 26.6. The builder checks the
2027 column against the [entry table](https://www.eduhk.hk/acadprog/downloads/EdUHK_Entrance%20Requirements%20and%20Admission%20Score%20Calculation.pdf)
and retains the original figures and weights separately.

JS8007 and JS8013 share one premium across eligible Category A and
[Applied Learning subjects](https://www.eduhk.hk/acadprog/downloads/EdUHK_ApL%20Recognition%20and%20Subject%20Weightings.pdf).
JS8507 requires Chinese and English at level 2, plus three other subjects.
Mathematics and an attained CSD can each fill one of those three. CSD carries
zero points. Up to two ApL courses can count. The parser emits four alternative
eligibility patterns to cover the presence or absence of Mathematics and CSD.
Liberal Studies can replace CSD and earns its own points in the best five.
Together they fill one position. The [2027 calculator](https://pappl.eduhk.hk/score-calculator/)
also confirms that one Category C language counts, even if three appear in the
applicant’s profile. The single ApL limit for degrees applies to both entry
and scoring. The diploma permits two.

Of 29 archived calculator profiles, 26 agree directly. The other three each
have four numeric subjects and an attained CSD. For example, Chinese 2,
English 2, Mathematics 2 and History 2 earn 3 + 3 + 2 + 2 = 10. The displayed
calculator total is 11, although its displayed components sum to 10. This
estimate follows the explicit exclusion of CSD in both the
[JUPAS requirements](https://www.jupas.edu.hk/en/programme/eduhk/JS8507/)
and the EdUHK entrance table. The programme carries a warning. The tests
check the published total and separately record the one-point discrepancy.
An independent check enumerates 576 combinations of Mathematics, CSD,
Liberal Studies and four possible electives. It compares each of the
calculator’s alternative entry routes with the simpler three-subject count.

### HKBU

The [2027 entrance requirements](https://admissions.hkbu.edu.hk/content/dam/ao-assets/document/news/JUPAS_GER_PER.pdf)
and [official calculator](https://admissions.hkbu.edu.hk/admissions/hkdse.html)
agree on the sampled subject weights. JS2660 changes Health Management and
Social Care from 1.3 to 1.5. JS2950 removes the Chinese premium. JS2960
changes Mathematics and several electives, including the fashion option of
Technology and Living. JS2110 and JS2120 now accept Category C.

The School of Communication still linked its [2026 course list](https://comm.hkbu.edu.hk/content/dam/comm-assets/document/admissions/comm-apl-2026-entry.pdf)
on 23 December 2026. JS2310’s updated calculator accepted 77 of 104 distinct
ApL courses, with 31 premiums. Its prior course list accepted 87 with 21
premiums. These counts precede expansion of the former names of courses 702
and 718. JS2370’s general ApL tick in the 2027 table was checked with six
calculator cases. JS2025’s table and calculator exclude ApL, although the
JUPAS notes mention a list to come. These programmes retain review notes.

Each archived ApL case holds four scoring subjects at level 4, adds attained
CSD and tests one Distinction II elective. A rejection is recorded only for
the calculator’s explicit admissions-requirement failure. The academic cases
cover 21 codes. JS2010 was absent from the calculator and uses the
[faculty’s list](https://fass.hkbu.edu.hk/en/programmes/undergraduate-programmes/undergraduate-major-programme.html).

The 150 single-course cases include the Academy of Film’s 26 named courses.
For [JS2620](https://www.jupas.edu.hk/en/programme/hkbu/JS2620/), JUPAS and
the [programme page](https://admissions.hkbu.edu.hk/programmes/faculty-of-arts-and-social-sciences/bachelor-of-arts-hons-in-physical-education-and-recreation-management-year1.html)
list nine courses. The calculator accepts only three for entry, though it
scores other listed courses when an applicant qualifies separately. The
estimate follows the published nine and flags the discrepancy.

The 780 paired cases lower Mathematics to level 2 and combine two Distinction
II results. Across 15 programmes this checks all 104 ApL courses and reveals
22 additional multipliers of 1.2. JS2340 gives the premium to five courses,
JS2660 to nine and JS2910 to eight. The GER/PER weighting column covers
Category A only. No 2026 ApL weight table was available for these three
programmes, so their comparison retains standard ApL points. A further 47
profiles check multiple languages, exclusions and mixed elective combinations.
One academic elective is still required. Two ApL grades or three languages
can score when they appear among the best five.

### Lingnan

Pages 6–17 of the [2027 requirements](https://www.ln.edu.hk/admissions/ug/f/upload/629/3362/Admission%20Requirements_JUPAS%20%28UG%20Website%29%2026-27.pdf)
give the academic and ApL course weights. Several pages lack a top border.
The extractor restores the edge from the vertical lines to preserve first
rows and continuations. Historical area membership comes from the 101-course
table in the archived communication PDF. The current 52 courses are
cross-checked against the [EDB 2025–27 list](https://www.edb.gov.hk/attachment/en/curriculum-development/cross-kla-studies/applied-learning/course-information/2025-2027/Full%20Course%20List%202025-27%20Cohort_2024%201216.pdf).

On 23 December 2026 the [score calculator page](https://www.ln.edu.hk/admissions/ug/page/detail/114)
still offered the 2026 calculator. Fifty additional cases checked 42
discontinued courses, four controls, two previously unmatched spellings and
two returning courses. The archived result contains 77 accepted programme
scores. In the remaining 1,073 programme/course pairs the calculator returned
no programme score for the test profile. The historical view checks that the
course contributes no points in those pairs.

Twelve additional profiles supply 170 programme totals and two explicit
rejections. In JS7214, Chinese 4, English 4, Mathematics 3, Physics 3 and
AI in Business at Distinction II give 25 on the historical scale. Adding a
second Distinction II raises the total to 26. Removing Physics leaves only
two ApL electives and fails entry. The calculator accepts two language
certificates as the only electives, despite an error message suggesting one
language. It scores up to four. These cases carry a warning for applicants
who depend on two languages for eligibility.

The entry estimate retains the previous conversion of Attained, Distinction I
and Distinction II to 3, 3 and 4. JS7123 retains the previous Category C
multiplier of 1.25. Confirm these policies when the new calculator is public.
Urdu C, D and E have historical points but no published
2027 conversion. For JS7905, [EDB code 668](https://applications.edb.gov.hk/circular/upload/EDBCM/EDBCM25127E.pdf#page=16)
uses the earlier title for this examination. JS7606 lists KOL Marketing and
Generative AI, which EDB places in the [2028 examination](https://www.edb.gov.hk/attachment/en/curriculum-development/cross-kla-studies/applied-learning/course-information/2026-2028/26_KOL%20Marketing%20and%20GenAI%2826-28%29_e.pdf).

## Reproducible checks

Run from the repository root after `npm run data:2027`. The HKUST oracle
needs the Playwright Chromium installation in the project’s Python environment.

```sh
~/miniconda3/envs/jupascal/bin/python scripts/extraction/test_rules_ust_edu_bu_ling.py
node scripts/extraction/test_hkbu_lingu_eduhk.mjs
node scripts/extraction/test_hkust_oracle.mjs
node scripts/extraction/test_hkust_oracle.mjs --extended
node scripts/extraction/test_hkust_oracle.mjs --legacy --extended
node --test scripts/utils/test_hkust_weight_coverage.mjs
JUPAS_CYCLE=2027 npm run audit:weights
```

Routine builds read only archived responses. To refresh HKBU’s public cases,
run `scripts/extraction/hkbu_2027_sources.py` with the project Python
interpreter, first without arguments, then with `--apl` and finally with
`--pairs`. The last stage makes 827 sequential, throttled calculator requests.
`eduhk_2027_sources.py` uses Playwright to enter synthetic grades on EdUHK’s
public form and waits for the final displayed score. The separate
`lingu_2027_sources.py` refreshes
the 2026 calculator supplement. Retain its archived responses if Lingnan
switches its public calculator to the next year. A future 2027 collection
needs a distinct destination and new controls.
