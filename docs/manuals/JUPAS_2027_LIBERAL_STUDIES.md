# Liberal Studies and 2027 entry

A pre-2024 Liberal Studies result of level 2 or above can meet the
Citizenship and Social Development (CSD) minimum where earlier sittings
qualify. Whether that grade earns points is a separate decision. The two
subjects can fill one position together at most. Liberal Studies cannot
also satisfy a missing elective.

The 2027 builder checks each programme's [JUPAS](https://www.jupas.edu.hk/en/programme/hku/JS6004)
requirements and adds the policy from
`scripts/extraction/liberal_studies_2027.py`. Each policy has a source.
A review note identifies cases where programme restrictions, missing
sitting dates or an unpublished scoring rule affect the estimate.

## How the calculator handles 432 programmes

| Treatment | Programmes | Institutions |
| --- | ---: | --- |
| Graded result can earn points | 104 | EdUHK 26, HKMU and its SSSDP programmes 50, VTC 11, HKU 17 |
| Treat a qualifying result as two points | 8 | Tung Wah College |
| Accept for entry and exclude from the score | 277 | CityUHK, CUHK, HKBU, HKUST, Lingnan, PolyU and other SSSDP providers |
| Earlier result outside ordinary programme years | 43 | HKU |

- [PolyU](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-general-entrance-requirements)
  and [Lingnan](https://www.ln.edu.hk/admissions/ug/f/upload/629/3362/Admission%20Requirements_JUPAS%20%28UG%20Website%29%2026-27.pdf#page=2)
  limit substitution to applicants who did not take CSD subsequently.
  A failed CSD attempt still counts as having taken CSD.
- [EdUHK](https://www.jupas.edu.hk/en/programme/eduhk/JS8008)
  includes the grade in its Best Five. For the
  [JS8507 diploma](https://www.jupas.edu.hk/en/programme/eduhk/JS8507),
  CSD or Liberal Studies can be one of three subjects alongside Chinese
  and English. Applicants can also meet that route with three electives
  and neither CSD nor Mathematics.
- [HKMU's calculator](https://admissions.hkmu.edu.hk/ug/jupas/) and
  [VTC's degree entry rules](https://www.vtc.edu.hk/admission/en/admission-s6/)
  count the better of the two results once. Attained CSD earns 2 points.
  For HKMU the calculator's programme requirements explicitly state the
  value, including for SU40 and SU50. Its generic numeric core-level table
  omits Attained. `Reference(2027)/HKMU/calculator.json` identifies the
  dated entry cycle, calculator asset and hash.
- [Tung Wah College](https://www.twc.edu.hk/en/Administration_Units/reg/our_service/prospective_students/admission_requirement)
  treats a qualifying result as Attained CSD. Even a 5** contributes only
  2 points when selected.
- [CityUHK's 2026 score publication](https://www.jupas.edu.hk/f/page/13806/CityUHK_2026.pdf#page=11)
  and the programme requirements for [CUHK](https://www.jupas.edu.hk/en/programme/cuhk/JS4502),
  [HKBU](https://www.jupas.edu.hk/en/programme/hkbu/JS2010) and
  [HKUST](https://www.jupas.edu.hk/en/programme/hkust/JS5300) inform
  the entry-only treatment. A 5** in Liberal Studies cannot raise the
  CUHK JS4502 total or satisfy its four-5** condition.
- The published criteria for [Saint Francis University](https://www.jupas.edu.hk/en/programme/sssdp/JSSA01),
  [Hang Seng](https://admission.hsu.edu.hk/undergraduate-admissions/year-1-entry/hkdse-sssdp/entrance-requirements/),
  [UOW College](https://www.uowchk.edu.hk/study-at-uowchk/admission-requirements/)
  and [Shue Yan](https://uao.hksyu.edu/en/qualifications/dse)
  leave the score treatment unconfirmed. Their 17 programmes are marked
  for review. [Chu Hai](https://www.chuhai.edu.hk/en/hkdse-students)
  uses a four-subject calculation excluding CSD.

## HKU sitting limits

[HKU's general requirements](https://admissions.hku.hk/apply/jupas)
recognise a previous Liberal Studies result. The
[programme standards](https://admissions.hku.hk/api/hkdse/admission_standard)
also restrict the years or number of sittings considered. The
[public calculator](https://admissions.hku.hk/apply/jupas/score-calculator)
accepts grades without asking their dates, so a numeric result alone
cannot establish eligibility.

Of 60 programmes, 17 allow a combination of sittings that could include
2023. Where a programme uses the latest two or three sittings, check the
applicant's actual sittings. Sixteen of these programmes use a multiplier
of 1 for Liberal Studies. JS6602 uses 1.5.

For 43 programmes the published years exclude all Liberal Studies sittings.
The estimate conservatively excludes the grade for the ordinary programme
route. The applicant should check whether HKU will still accept it for the
general CSD requirement. [JS6133](https://www.jupas.edu.hk/en/programme/hku/JS6133)
mentions individual review. [HKUMed](https://hkumed-ugadmissions.hku.hk/ug_programmes/bachelor-of-medicine-and-bachelor-of-surgery/)
recognises the general substitution but limits JS6456 to 2025–2027.
JS6626 explicitly requires the first attempt in 2027, subject to approval.

## Offline checks

```sh
JUPAS_OFFLINE=1 ~/miniconda3/envs/jupascal/bin/python -m unittest discover -s scripts/extraction -p 'test_liberal_studies_2027.py'
node scripts/audit_liberal_studies_2027.mjs
```

The checks cover missing results, grades 1 and 2, failed CSD, both results
together, input order and duplicate counting across the roster. The HKU
archive adds 180 responses across 60 programmes with CSD, Liberal Studies
2 and Liberal Studies 5**. The [collection instructions](JUPAS_2027_CUHK_HKU_POLYU.md#reproducing-the-checks)
describe how to refresh the examples.
