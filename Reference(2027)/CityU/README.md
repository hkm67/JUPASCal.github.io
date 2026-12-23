# CityUHK 2027 entry

The archived [CityUHK publication hosted by JUPAS](https://www.jupas.edu.hk/f/page/13806/CityUHK_2026.pdf) is version 2.0 of 26 November 2026. Pages 2–10 give 2027 requirements, subject weights and scores. Page 11 gives the exceptions. [CityUHK Teachers’ Corner](https://www.cityu.edu.hk/admo/explore/teachers-corner) confirms that the benchmarks apply the **2027 formulas** to the **2026 Main Round** cohort. All programmes count five subjects and use weights of 1, 1.25 or 1.5.

## Reproduce

Run from the app root. The first command imports the staged PDF after matching the roster, parsed JUPAS requirements and independent score extraction. Adding `--check` compares without writing. The second and third commands need only the archived files.

```sh
~/miniconda3/envs/jupascal/bin/python -B scripts/extraction/cityu_2027.py --stage build/jupas-2027
~/miniconda3/envs/jupascal/bin/python -B scripts/extraction/cityu_2027.py --check
~/miniconda3/envs/jupascal/bin/python -B scripts/extraction/test_cityu_2027.py
```

## Interpretation

- `CityU_2027_Data.json` contains 60 records sorted by JUPAS code. `scores_2026` has median and lower quartile for 58. JS1063 and JS1120 have null benchmarks. The publication marks JS1120 subject to University approval.
- Unlisted weights default to 1. `calculation_constraints` lists subjects that must count. JS1050–JS1053 include at least one of Biology, Chemistry or Physics in addition to the three scored cores. JS1211 gives only one 1.5 multiplier across compulsory and extended maths. JS1200 weights M1 and M2 differently.
- `min_requirements_2027` describes two distinct electives. JS1202 also has a full alternative for Maths level 3 with Chemistry and any other permitted elective. `elective_policy` restricts unspecified electives. M1 and M2 count once at most. Nine programmes accept restricted Applied Learning results. The five Creative Media rows retain course clusters, with the [JUPAS spelling](https://www.jupas.edu.hk/en/programme/cityuhk/JS1041) for Media Production and Public Relations. Mapping each cluster to individual eligible courses still needs verification.
- `CityU_2027_Scale.json` gives Category A and language-specific Category C conversions. The PDF labels the Category C scale 2026. It matches the current [CityUHK JUPAS admission scale](https://www.cityu.edu.hk/admo/admissions/jupas-admission) checked on 22 December 2026. These files are staging inputs only.

Past Liberal Studies level 2 can satisfy CSD. Neither subject scores. Alternative Chinese qualifications, legacy combined subjects, discretionary admission, portfolios and non-academic requirements such as [JS1801 veterinary experience](https://www.jupas.edu.hk/en/programme/cityuhk/JS1801) require separate handling. The independent checks cover catalogue codes, academic levels, elective names and groupings, ApL names and benchmarks. Formulas and weights come from the PDF. The university calculator was unavailable for an independent scoring comparison.
