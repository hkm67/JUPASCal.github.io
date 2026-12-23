# 2026 entrance requirements, subject weights and admission scores

The December 2026 rollover review checked entrance routes, subject
multipliers and all 154 advisories from the 2026 data validator. It found
corrections for CityUHK Chemistry, HKU and PolyU subject weights, and the
way the calculator compares applicants with four sets of admission scores.
This review concerns the **2026 entry cycle**. Most comparisons use
2025 admissions, including some results recalculated under 2026 rules.

## CityUHK JS1202

The [BSc Chemistry requirements](https://www.cityu.edu.hk/admo/programmes/bsc-chemistry)
and the [archived 2026 entrance table](../../Reference%282026%29/CityU/2026_JUPAS_EntranceRequirements.pdf#page=4)
require level 3 Chemistry on both routes.

| Mathematics | Chemistry | Additional level 3 elective |
| --- | --- | --- |
| 3 | 3 | Any permitted elective |
| 2 | 3 | Biology, BAFS, Design and Applied Technology, ICT or Physics |

The archived calculator lists Biology + Physics under its Chemistry
requirement on the first route, but omits Physics + Chemistry.
The second route already recognised combinations containing Chemistry.
The 2026 builder now applies that same interpretation to both routes.
The boundary tests include both combinations with Chemistry at levels 2
and 3, plus Biology + Physics alone as a negative case. History isolates
the first route and ICT exercises the second.

The current university table does not explicitly name old Combined
Science results. Applicants relying on a legacy certificate should
confirm the substitution with CityUHK.

## HKU JS6602

The active 2026 comparison uses HKU's 2025 result distribution and its
six-subject formula. [JUPAS pages 40 and 41](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf#page=40)
list the formula and Weighting 9. Either M1 or M2 receives a multiplier
of 2. The former correction file gave a module only 1.5. Its six
language weights were unused because this programme permits an Other
Language for eligibility only.

With Chinese, English, Mathematics, Biology and Economics at level 4,
attained CSD and either module at 5**, the score is 53. English,
Mathematics and Biology contribute 8 each. Chinese and Economics
contribute 6 each, and the module contributes 17. The previous total
was 48.75. Replacing the module with Japanese N1 leaves 36 points. The
[2027 calculator](JUPAS_2027_CUHK_HKU_POLYU.md) uses the later five-subject
formula for the 2026 score comparison.

## PolyU Applied Learning

[PolyU's general requirements](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-general-entrance-requirements)
allow a single relevant Applied Learning course at Distinction (I) or
above to meet one elective requirement. [Admission selection](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-admission-selection)
uses the same relevant courses for scoring. The 2026 calculator now
checks eligibility against the 2026 list while retaining the 2025 list
for historical score comparisons.

Six programmes added 13 course choices between the two years. Except
where indicated, the 2026 weight is 5. The linked subject tables list
all of them on page 1.

| Programme | New choices for 2026 |
| --- | --- |
| [JS3005](https://www.polyu.edu.hk/aradm/jupas/2026_JS3005_SW.pdf#page=1) | Computer Game and Animation Design, Data Application for Business (10), Health Care Practice, Rehabilitation Care Practice |
| [JS3008](https://www.polyu.edu.hk/aradm/jupas/2026_JS3008_SW.pdf#page=1) | Food Technology and Nutrition |
| [JS3150](https://www.polyu.edu.hk/aradm/jupas/2026_JS3150_SW.pdf#page=1) | Foundation in Chinese Medicine, Gerontech and Services, Innovation and Entrepreneurship |
| [JS3237](https://www.polyu.edu.hk/aradm/jupas/2026_JS3237_SW.pdf#page=1) | Innovation and Entrepreneurship (7), Tech Basics |
| [JS3255](https://www.polyu.edu.hk/aradm/jupas/2026_JS3255_SW.pdf#page=1) | Food Technology and Nutrition |
| [JS3290](https://www.polyu.edu.hk/aradm/jupas/2026_JS3290_SW.pdf#page=1) | Gerontech and Services, Innovation and Entrepreneurship |

[JS3150 in 2025](https://www.polyu.edu.hk/aradm/jupas/2025_JS3150_SW.pdf#page=1)
also accepted Exercise and Fitness Coaching, which dropped off the
2026 list. Across the 46 PolyU programmes the 2026 picker supports 117
programme–course pairs for comparison and 129 for entry. The source
test checks each weight against the historical subject tables and the
[archived 2026 calculator](../../Reference%282026%29/PolyU/polyu_drupal_settings.json).

### JS3240 Vocational English

The [2025](https://www.polyu.edu.hk/aradm/jupas/2025_JS3240_SW.pdf#page=1)
and [2026](https://www.polyu.edu.hk/aradm/jupas/2026_JS3240_SW.pdf#page=1)
tables both give a weight of 5 to three Vocational English courses.
PolyU abbreviates the prefix to “ApL”, while the grade picker uses
“Applied Learning”. The builder now matches English Communication,
English for Business Services and English for Service Professionals
in the eligibility list and both years' weights.

Nine independent checks cover the three courses at three attainment
levels. Each applicant has level 3 in Chinese, English, Mathematics
and Biology, with CSD attained. The four subjects contribute
30 + 30 + 21 + 15 = 96 points.

| Vocational English result | Eligible | Total |
| --- | --- | ---: |
| Attained | No | 96 |
| Attained with Distinction (I) | Yes | 111 |
| Attained with Distinction (II) | Yes | 116 |

### JS3160 legacy courses

[PolyU's original 2026 subject table](https://www.polyu.edu.hk/aradm/jupas/2026_JS3160_SW.pdf#page=1)
assigns 5 to each of the following legacy Applied Learning courses. None
is available in the 2026 grade picker. The source weights remain intact.

| Course code | Subject |
| --- | --- |
| B590 | Sports Coaching and Management |
| B639 | Innovative Product Design |
| B656 | Fundamental Health Care |
| B658 | Electronic Product Design in Action |
| B667 | Mobile and Online Apps Development |
| B694 | Internet of Everything Application |

[HKEAA identifies B590](https://www.hkeaa.edu.hk/en/hkdse/assessment/subject_information/category_b_subjects/Science/590_Samples.html)
as an earlier subject. Its first appearance in the app's 2027 picker
does not indicate the year the course was introduced.

## Film courses B609 and B702

[HKBU's course table](../../Reference%282026%29/HKBU/apl_sources/comm-apl-2026-entry.pdf#page=1)
gives distinct codes to Film and Video Studies (also called Film and
Video, B609) and Film and Transmedia (B702). The 2026 picker includes
B702 only. The calculator previously credited B702 wherever B609 was
listed. Correcting the alias has three effects.

- The [HKBU JS2025 list for 2026](../../Reference%282026%29/HKBU/hkbu_apl.json)
  and PolyU JS3240 tables recognise B609 alone. B702 no longer fulfils
  an elective requirement or adds points on either programme. HKBU's
  [2025 requirements](../../Reference%282025%29/HKBU/HKBU%202025%20Weighting.pdf#page=2)
  say “specified subjects” without listing them. For JS2025, the 2026
  list also informs the historical estimate.
- [CUHK JS4386](../../Reference%282026%29/CUHK/ApL-2026.pdf#page=5)
  also lists B609 alone. Only the advisory course list changes, since
  CUHK awards no fixed score or eligibility credit for these courses.
- [PolyU JS3050](https://www.polyu.edu.hk/aradm/jupas/2026_JS3050_SW.pdf)
  and [JS3569](https://www.polyu.edu.hk/aradm/jupas/2026_JS3569_SW.pdf)
  explicitly list both courses and retain B702.

## Corrections from the cross-cycle checks

The [2026 JUPAS listings](../../data/raw/jupas_programme_details_2026.json)
give the actual number of elective passes each SSSDP provider requires.
Thirty-six courses require a single elective. The other 21 are HKMU
places with two elective requirements, as are the 28 regular HKMU
programmes. JSSU40 and JSSU50 reserve one place for an academic subject
or a Mathematics module. A second pass in an Other Language or Applied
Learning alone cannot replace it.

- **THEi** uses Chinese, English and Mathematics, attained CSD worth
  two points and one elective in the [2025 comparison](https://www.jupas.edu.hk/f/page/3669/af_2025_SSSDP.pdf#page=9).
  The archived 2026 listings for JSSV09, JSSV13 and JSSV14 double
  Physical Education. The 2025 table gives no multiplier, so JSSV09 and
  JSSV13 retain the unweighted comparison. JSSV14 has no earlier result.
- **Tung Wah** counts attained CSD at 2 in its [best five](https://www.jupas.edu.hk/f/page/3669/af_2025_SSSDP.pdf#page=12).
  JSST03 accepts Health Care Practice at Distinction I. Note 2 recognises
  Integrated and Combined Science taken in 2012–2023. The calculator
  applies the same level 3 minimum as for the named science subjects.
  These alternatives are separate from the preference for Physics.
  JSST01 requires a Category A elective. JSST08 names three sciences.
- **Shue Yan** includes CSD at 2 in the best five. **Saint Francis**
  restricts JSSA01 and JSSA03 to Category A. **Chu Hai** JSSC02 uses
  three cores plus one elective. A qualifying language can satisfy its
  entry rule, but the table gives no points for the language. The 2025
  HKMU score publication does not specify a CSD score, so its historical
  treatment remains uncertain.
- **PolyU** JS3337 and JS3648 require two Category A electives at level 3.
  A Mathematics module counts as one. A language can raise the score
  without satisfying that requirement.
- **CUHK Medicine** applies the [faculty's lowest-grade rule](https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/programme-and-admission/mbchb-and-gps/admissions/faq)
  to all six graded subjects. With five graded subjects it follows the
  central calculator. See the [five-subject caveat](JUPAS_2027_CUHK_HKU_POLYU.md#cuhk).
- **HKUST** uses ordered formula positions and the published bonus
  rules. The 2026 replay covers all 33 programmes and 381 profiles on
  both formula years. JS5901 is the exception. Its [requirements table](../../Reference%282026%29/HKUST/ADMISSIONS-REQUIREMENTS-2026.pdf)
  gives the science subject twice the weight used by the old calculator.
  The audit matches that calculator when it substitutes its multiplier
  in all 384 affected comparisons, and checks the published weight in
  the app. Every other comparison agrees directly.

## Independent entrance checks

The first comparison with the [archived JUPAS requirements](../../data/raw/jupas_programme_details_2026.json)
found 7,111 differences across 114 programmes when the three graded core
results were fixed at 5 and CSD was attained. The independent parser reads
the programme table, alternatives and notes before loading the generated
requirements. Counts refer to synthetic inputs, including both modules
tested separately.

| Programmes | Cases corrected | Reason |
|---|---:|---|
| 62 CUHK | 616 | M1 or M2 plus a language had filled two places without an ordinary elective. |
| 33 HKU | 328 | The same issue affected the second place on routes that require a module. |
| 17 HKBU | 170 | The first elective must be a Category A subject excluding the modules. |
| HKU JS6602 | 324 | Both Technology and Living strands qualify at Level 4. The Fashion, Clothing and Textiles strand had been omitted. |
| EdUHK JS8507 | 5,673 | Maths at Level 2 and attained CSD can each count towards the three results beyond Chinese and English. CSD earns no points. |

See the [CUHK guide](../../Reference%282026%29/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf#page=1),
[HKU entry terms](https://admissions.hku.hk/apply/jupas),
[HKBU entrance table](../../Reference%282026%29/HKBU/2026-GER-PERs.pdf#page=1)
and [EdUHK table](../../Reference%282026%29/EdUHK/EdUHK_Entrance_Requirements_and_Admission_Score_Calculation.pdf#page=2).
The corrected data passed all 6,334,220 elective checks.

The separate core sweep found that **Lingnan JS7225 Data Science**
requires [Level 3 in compulsory Mathematics](../../Reference%282026%29/LingU/Admission_Requirements_JUPAS_2026.pdf#page=2).
The university-wide minimum is 2. The calculator now follows the programme
table. All 938,223 core checks passed, including the alternative routes for
JS1202, JS4238 and JS8507. See the [coverage definition](ROLLOVER_2027.md#boundaries-weights-and-independent-sources).

### Score conversions and shared weights

- [CUHK Medicine](../../Reference%282026%29/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf#page=10)
  awards 6 for Japanese N1 and 5 for N2. The previous lookup applied
  the university-wide 7 and 5.5 to language-specific grades. JS4501 and
  JS4502 now carry their full per-language scale. With 34 points across
  the other five results, N1 reaches the 40-point JS4502 cutoff and N2
  falls one point short.
- [EdUHK JS8007 and JS8013](../../Reference%282026%29/EdUHK/EdUHK_ApL_Recognition_and_Subject_Weightings.pdf#page=1)
  give **one** eligible subject a ×1.5 weighting across Categories A and
  B. With three core results at 3, Economics 3 and AI in Business at
  Distinction II, JS8007 gives 18 points. The two separate weightings
  previously gave 19.5. The 2025 comparison uses the published figures
  recalculated with 2026 weights.
- [HKBU's 2026 Communication table](../../Reference%282026%29/HKBU/apl_sources/comm-apl-2026-entry.pdf#page=2)
  lists 21 multipliers above 1 for JS2310. Fifteen are selectable in the
  2026 app. For the 2026 formula, three core results at 3, History 3 and
  AI in Business at Distinction II score 18.7. The 2025 comparison remains
  17.5. JS2370 uses a flat multiplier of 1 for these courses.
- **HKUST** rounds the bonus to cents before adding it to the five
  subjects. With Chinese 4, English 5, Mathematics 5**, CSD attained,
  History 3, Music 2, Physics 5** and Tourism 5**, JS5118 adds 1.13 for
  History. The score of 43.13 equals the median. Keeping 43.125 in the
  comparison had put the applicant below the median despite displaying
  the same score.
- **CUHK JS4601** gives the premium to the three highest weighted
  contributions. The [calculator replay](../../Reference%282027%29/CUHK/calculator_cases.json)
  checks the order. Chinese 3, English 4, Mathematics 5, CSD attained,
  Physics 3, Economics 5**, Geography 5* and M2 4 give 39.5.
- **HKU JS6858** requires a Mathematics result and a science result in
  separate positions. With Chinese, English, Mathematics, M1, Economics
  and History at 5**, CSD attained and Biology 3, Biology still occupies
  the science position. The [historical formula](../../Reference%282026%29/HKU/af_2025_HKU.pdf#page=3)
  gives 65.5. See the [Other Language rules](CATEGORY_C_LANGUAGE_RULES.md#hku)
  for the restrictions on combining a language with M1 or M2.
- **PolyU JS3004** checks the converted points for a sixth subject.
  Recognised Other Language and Applied Learning results can earn the
  bonus. With Chinese 5*, English 5**, Mathematics 5*, CSD attained,
  Physics 5** and BAFS 5*, Japanese N1 adds 4.25 to 338 for a total of
  342.25 under both formula years. The [archived calculator](../../Reference%282026%29/PolyU/polyu_calculator.js)
  supplies the reference calculation.

## Review of the validator advisories

The initial data version `8f5fd49a4790` produced 154 advisories across
130 programmes. After the corrections, `c1e62885865a` produced 142 across
118 programmes. Both runs had zero validation errors. A programme can
trigger several checks, and a single weight warning can list many courses.

| Check | Initial | After review | Finding |
| --- | ---: | ---: | --- |
| `year_changes` | 65 | 53 | Removed 21 equivalent M1/M2 warnings after correcting the JS4428 weights. Added seven CityUHK core changes and two THEi Physical Education multipliers. |
| `benchmark` | 41 | 41 | 37 ties and four cases where the lower quartile exceeds the median. |
| `score_type` | 23 | 23 | 22 HKBU estimates and one CUHK projection. |
| `noncanonical_weight_key` | 14 | 14 | 13 PolyU programmes still include courses outside the 2026 picker. |
| `new_programme` | 11 | 11 | 11 programmes lack a usable 2025 result for the same code. |

### Comparing scores when the lower quartile exceeds the median

For the four programmes below, the calculator uses **only the published
mean** to compare applicants. The data retain the two other values under
their original labels for inspection. The linked pages show the profiles
for HKBU and the published totals for PolyU.

| Programme | Median position | Lower-quartile position | Published mean |
| --- | ---: | ---: | ---: |
| [HKBU JS2370](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf#page=11) | 20.80 estimated | 22.00 estimated | 21.85 |
| [HKBU JS2950](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf#page=15) | 18.75 estimated | 19.75 estimated | 19.73 |
| [PolyU JS3569](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf#page=28) | 178 | 190 | 200 |
| [PolyU JS3624](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf#page=30) | 278 | 279.5 | 285.6 |

[HKBU describes the two profiles](../../Reference%282026%29/HKBU/af_2025_HKBU.pdf#page=1)
as results of applicants at specific positions on an offer ranking list.
Selection can include factors beyond exam scores. For JS2370, excluding
CSD, the best five grades already total 19 at the median position and
20 at the lower-quartile position before weighting. Applying
[HKBU's 2025 multipliers](../../Reference%282025%29/HKBU/HKBU%202025%20Weighting.pdf#page=4)
of 1.25 for English, 1.1 for Mathematics and 1.15 for Visual Arts gives
20.8 and 22.0 if the highest elective is Visual Arts. The published
profiles leave the elective names unspecified.

### Ties, estimates and missing scores

The [2025 JUPAS results](https://www.jupas.edu.hk/f/page/3667/af_2025_JUPAS.pdf)
and institutional tables support 32 of the 37 ties directly, including
the recalculated 2026 figures for CityUHK JS1071 and EdUHK JS8007. CUHK
JS4070 reports 24.5 at all three quartiles. The remaining five ties are
HKBU estimates for JS2110, JS2120, JS2510, JS2660 and JS2910.

All 22 HKBU means and 44 grade profiles match the published rows.
Recomputing the totals by assigning higher elective weights to higher
grades reproduced 43 of 44 estimates. For JS2660 the calculator assigns
Health Management and Social Care ×1.1 to a level 4 elective at the
lower quartile, giving 25.4. Assigning it to the level 5 elective gives
25.5. The public grades alone cannot resolve this choice. JS2340 and
JS2960 use 2026 weights for both profiles and applicant scores. Their
original unweighted means remain separate.

The 11 codes without a usable historical result are JS1300, JS3000,
JS3160, JS4111, JS4898, JS6200, JS6236, JS6626, JS9775, JSSU66 and
JSSV14. The validator's `new_programme` label also covers suppressed
and unavailable scores. [CUHK's archived calculator](../../Reference%282026%29/CUHK/cuhk_raw_data.json)
provides a projection of 24 for JS4111. No observed median was available.

### Annual changes and legacy courses

The 53 change warnings cover CityUHK (14), PolyU (8), HKUST (7),
CUHK (4), HKBU (5), HKU (5), EdUHK (4), Lingnan (4) and THEi (2). The review
checked the institutions' annual tables, including all 61 changed PolyU
multipliers. Several differences need context.

- CUHK lists the same multiplier for M1 and M2 separately in one year
  and as a choice of one module in the next. This affected 21 programmes.
  For JS4428, the [2026 table](https://www.jupas.edu.hk/f/page/13821/CUHK_2026.pdf#page=3)
  assigns ×1.25 to Chinese and English. Biology, BAFS, Chemistry, Economics,
  ICT and Physics retain ×1.5 in both years. The former ×1.25 reading for
  those six electives produced a spurious change notice.
- CUHK JS4903 includes Chinese, English and Mathematics in its
  [2025 comparison](../../Reference%282026%29/CUHK/af_2025_CUHK.pdf#page=3),
  with double weight for English. The [2026 calculation](../../Reference%282026%29/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf#page=9)
  includes English at ordinary weight plus the best four other subjects.
- HKU JS6224 includes English, Mathematics and either M1 or M2 in its
  [2025 comparison](../../Reference%282026%29/HKU/af_2025_HKU.pdf#page=4).
  The [2026 calculation](../../Reference%282026%29/HKU/HKU-JUPAS-Admissions-Information-2026.pdf#page=6)
  requires English and Mathematics plus the best three other subjects.
  HKU lists an extended module as preferred for 2026 entry.
- HKU JS6602 moves from six subjects to five. The annual comparison
  excludes spurious changes caused by inconsistent subject labels.
- [CityUHK's 2025 table](../../Reference%282025%29/CityU/2025_JUPAS_Admission_Score_Formula_and_Admission_Scores.pdf#page=1)
  lists three cores and two electives for JS1000, JS1001, JS1007, JS1017,
  JS1018, JS1019, JS1026 and JS1027. Its [2026 table](../../Reference%282026%29/CityU/2026_JUPAS_AdmissionScoreFormulaAndScores.pdf#page=1)
  uses the best five with different compulsory subjects. All eight
  changes now appear in the annual comparison. JS1001 already had an
  English weight change, so the validator added seven programmes.
  The calculator compares against CityUHK's recalculated 2025 results.
- The [2025 HKBU table](../../Reference%282025%29/HKBU/HKBU%202025%20Weighting.pdf#page=5)
  names M1 for JS2940. The [2026 table](../../Reference%282026%29/HKBU/2026-GER-PERs.pdf#page=5)
  names both modules. The calculator already applies 1.5 to either module
  on the historical comparison as a modelling choice.

The 13 PolyU programmes initially contained 110 unmatched
programme–course pairs in their 2026 weights. Every weight matched the
corresponding [archived PolyU subject table](../../Reference%282026%29/PolyU/).
The JS3240 correction resolves three active courses. Separating B609
from B702 identifies three more legacy weights. All 110 pairs after
the review involve 37 distinct course names unavailable in the 2026 picker.
JS3160 repeats its six weights in the comparison field because it has
no 2025 result. This accounts for the fourteenth warning.

## Reproducing the observations

```sh
PY=~/miniconda3/envs/jupascal/bin/python
"$PY" scripts/utils/validate_unified.py --full
"$PY" scripts/utils/test_2026_apl.py
npm run audit:hkust:2026
npm run audit:hkust:engine -- --extended
npm run audit:cohort:2026
npm run audit:apl
npm run audit:category-c
npm run audit:jupas:2026
npm run audit:subjects:2026
npm run audit:thresholds:2026
JUPAS_CYCLE=2026 node scripts/audit_boundaries.mjs
JUPAS_CYCLE=2026 node scripts/audit_weight_coverage.mjs
```

Reports in `build/verification/` identify the tested data and inputs.
`jupas-requirements.json` includes the chosen electives for every core sweep.
`boundaries.json` gives the inputs, expected results and actual outcomes
for independent fixtures. `weights.json` identifies which multipliers
the calculator can exercise with supported input subjects.
