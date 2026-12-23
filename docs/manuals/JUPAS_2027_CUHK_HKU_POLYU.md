# CUHK, HKU and PolyU rules for 2027 entry

The 2027 calculator covers 180 programmes at these three universities. It
checks eligibility against 2027 requirements. For a comparison with published
2026 results it applies the formula that produced those results. The entry
estimate uses 2027 rules. Where no direct reference exists, both calculations
use the entry formula and the historical score stays blank.

| University | Programmes | Direct 2026 references | Codes without a direct reference |
| --- | ---: | ---: | --- |
| CUHK | 73 | 70 | JS4111, JS4472, JS4858 |
| HKU | 60 | 56 | JS6133, JS6236, JS6365, JS6743 |
| PolyU | 47 | 44 | JS3000, JS3923, JS3997 |

The builder in `scripts/extraction/rules_cuhk_hku_polyu.py` joins each
programme to the JUPAS roster by code. It checks the general subject minima
and uses the programme rules to resolve more specific elective choices,
multipliers, restrictions and bonuses.

## CUHK

CUHK's [calculator and update notice](https://admission.cuhk.edu.hk/application/jupas/programme-specific-requirements-and-score-calculator/)
still identified its rules as 2026 on 23 December 2026. CUHK expects to
replace it in March or April 2027. All 72 calculator entries agree with
the [archived 2026 handbook](https://raw.githubusercontent.com/JUPASCal/JUPASCal.github.io/d25d4255a42ffc4909bd0dd13497d17a3697fb58/Reference%282026%29/CUHK/Useful-Information-for-JUPAS-Applicants-2026.pdf).
The [2027 handbook](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf)
provides the entry rules for all 73 programmes.

- **JS4472 Robotics** appears on page 7. It requires level 4 Mathematics
  and a listed elective or module. Mathematics, M1 or M2, and Physics each
  receive 1.75. Biology, Chemistry, Design and Applied Technology, and ICT
  each receive 1.25. A module and an Other Language together cannot fill
  both elective places.
- **JS4361** adds Biology, Chemistry and Geography to the group from
  which one subject earns 1.5. **JS4898** adds a 1.3 English multiplier.
  **JS4903** requires English plus the best four others in both years.
- **JS4501 and JS4502** use the medicine conversion table on page 10.
  M1/M2 cannot meet an elective requirement. For five graded subjects,
  including Biology or Chemistry, the calculator adds half the module
  score. With six it can replace the weakest score with the average of
  that score and the higher module score. The [faculty FAQ](https://www.med.cuhk.edu.hk/study/prospective-students/undergraduate-study/programme-and-admission/mbchb-and-gps/admissions/faq)
  specifies the lowest of all six. The central calculator protects the
  required science. In four archived examples with five 5s, Biology or
  Chemistry at 3 and a module at 5**, the faculty rule gives 30 and the
  central calculator gives 29. Tests retain both figures. JS4502 also
  requires 40 points and at least four 5** results.
- With **five** graded subjects the faculty also mentions a higher grade
  condition. The central calculator adds half the module even for a lower
  or equal grade. For three core 5s, Biology 4 and Economics 5, the totals
  with no module and with module grades 2, 3, 4, 5 and 5** are respectively
  24, 25, 25.5, 26, 26.5 and 27.5. The app follows the central calculator
  for five subjects and flags the disagreement for applicants.
- The handbook's first page includes M1/M2 within Category A. Its second
  elective column allows a module on JS4550, JS4601 and JS4648.
  [JS4550's note](https://www.jupas.edu.hk/en/programme/cuhk/JS4550/)
  explicitly confirms this option. JS4648 accepts Geography at 4 and M1
  at 3. A language cannot replace either required subject on these courses.

The [CUHK FAQ](https://admission.cuhk.edu.hk/application/jupas/faq/)
identifies one Other Language for the second elective. The estimate uses
one language for scoring. Whether more can score is unconfirmed because
the public form omits Categories B and C. CUHK recognises specified
[Applied Learning courses](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/ApL-2027.pdf)
at Distinction I or II for additional consideration in 46 programmes.
CUHK does not publish the extra-elective bonus amounts, so the estimate
excludes those bonuses. Its [multiple-sitting table](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Arrangement-for-more-than-one-sitting-2027.pdf)
sets penalty bands for 17 programmes.

## HKU

The [2027 information table](https://admissions.hku.hk/sites/default/files/2026-09/HKU-JUPAS-Admissions-Information-2027.pdf)
and [admission standards](https://admissions.hku.hk/api/hkdse/admission_standard)
set the subject combinations and weighting tables. The [score calculator](https://admissions.hku.hk/apply/jupas/score-calculator)
confirms how the footnotes work. In 21 programmes, M1/M2 and a language
compete for one place. Nine can count a module and a language separately.
The other 30 exclude languages from the score. Every programme requires
at least one Category A elective. Applied Learning can support the
application but earns no calculated points.

- **JS6274** increases the Chinese multiplier from 1.5 to 2. **JS6298**
  now takes English, Mathematics and three other subjects without the
  former language, Mathematics or group multipliers.
- **JS6119 and JS6901** require one science and give additional sciences
  the same 1.5 multiplier. **JS6602** gives its other subjects 1.5,
  including a qualifying [Liberal Studies result](JUPAS_2027_LIBERAL_STUDIES.md).
- **JS6133** normally requires English level 4 and results from 2027.
  [JUPAS](https://www.jupas.edu.hk/en/programme/hku/JS6133) describes
  individual consideration for level 3 or earlier sittings.
- **JS6456 and JS6626** follow the [HKUMed instructions](https://hkumed-ugadmissions.hku.hk/ug_programmes/bachelor-of-medicine-and-bachelor-of-surgery/)
  dated 24 October 2026. JS6456 uses the latest result per subject in
  2025–2027, despite the central feed describing the best result.
  Enter the latest grade and identify retaken subjects for the 10%
  deduction. M1 and M2 count as one subject. JS6626 requires a first
  sitting in 2027, subject to approval. JS6107, JS6494 and JS6949 state
  a penalty without specifying its size, so no deduction is estimated.

## PolyU

The [current calculator](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-score-calculator)
uses the best five weighted subjects for every programme. **JS3240** drops
the compulsory Chinese and English positions and reduces the Chinese
multiplier from 10 to 7. Only the 15 programmes listed in the
[sixth-subject policy](https://www.polyu.edu.hk/saso/docdrive/jupas/Extra_Bonus_Score_for_Best_6th_Subject_for_2027_28.pdf)
award this bonus. The sixth result must reach level 3 or its equivalent.

The calculator returned scores for all 47 programmes with two Other
Languages as the only electives and with four languages. The programme
pages for [JS3337 Mental Health Nursing](https://www.jupas.edu.hk/en/programme/polyu/JS3337/)
and [JS3648 Nursing](https://www.jupas.edu.hk/en/programme/polyu/JS3648/)
require two Category A electives at level 3. M1 or M2 counts as one.
Languages can raise the score. The audit checks all eight affected
totals and independently requires the app to reject those profiles.

The [general requirements](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-general-entrance-requirements)
and [scoring FAQ](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-frequently-asked-questions-admission-score-calculation)
limit relevant Applied Learning to one course at Distinction I or above.
The calculator lists accepted courses for 16 programmes. The audit tests
one listed course in each, alone alongside science and in combinations with
one and three Other Languages. B609 Film and Video Studies and B702 Film
Production remain distinct.

## Reproducing the checks

Run from the repository root after generating the 2027 unified data.

```sh
JUPAS_OFFLINE=1 ~/miniconda3/envs/jupascal/bin/python -m unittest discover -s scripts/extraction -p 'test_rules_cuhk_hku_polyu.py'
node scripts/audit_cuhk_hku_polyu_2027.mjs
node scripts/audit_liberal_studies_2027.mjs
JUPAS_CYCLE=2027 node scripts/audit_boundaries.mjs
```

The offline replay uses the university forms' recorded responses in
`Reference(2027)/<university>/calculator_cases.json`. Each institution
has 12 fixed profiles and 20 generated profiles, one per seed. HKU and
PolyU each have 16 more for languages. CUHK has 10 targeted observations
and PolyU has 48 for Applied Learning. The sample covers every programme
available on the forms, with a separate handbook check for JS4472. It
does not enumerate all possible grade combinations.

| Calculator year | Programmes | Scores matched | Calculator rejections | Faculty score overrides |
| --- | ---: | ---: | ---: | ---: |
| CUHK 2026 | 72 | 1,974 | 336 | 4 |
| HKU 2027 | 60 | 2,118 | 762 | 0 |
| PolyU 2027 | 47 | 2,304 | 0 | 0 |
| Total | 179 | 6,396 | 1,098 | 4 |

A rejection is an explicit response to the submitted grades, recorded
as JSON null. It never supplies a numeric score. Manual fixtures test
annual changes, unusual minimum requirements and retakes separately.

To refresh the live evidence, run
`~/miniconda3/envs/jupascal/bin/python scripts/extraction/collect_cuhk_hku_polyu_cases.py`
with Playwright Chromium installed. It checks each form's year and roster,
then writes candidates to `build/calculator-cases/`. Compare those with
the archived evidence before replacing it. When CUHK updates its form,
retain the 2026 archive and check the new form against the 2027 handbook.
