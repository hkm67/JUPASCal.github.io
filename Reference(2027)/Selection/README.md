# Interviews and other selection activities for 2027 entry

Use the JUPAS code to trace a record to its programme page and university sources in
`selection_sources`. Admission requirements and historical comparisons are separate.
An interview, portfolio or test never adds or deducts calculated points.

- `schedules.json` captures HKU, EdUHK and HKBU session tables, the paginated
  PolyU schedule and the HKMU calculator's interview conditions. The HKMU
  conditions and programme codes must come from the same calculator asset,
  including the SSSDP programmes.
- `cityu.json` holds the reviewed CityUHK programme table.
- `programme_notices.json` records programme-specific evidence, standing
  departmental guidance, exemptions, additional requirements and conflicts.
  Review its linked pages whenever schedules change. Some notices check a
  phrase in the archived JUPAS description to catch changed requirements.

`verified` means the university publishes a relevant policy or schedule.
It can describe a conditional invitation or explicitly rule out an interview.
`unpublished` means a programme-specific announcement is missing or pending,
including the Lingnan schedule and some CUHK faculty notices. `review` flags
inconsistent or outdated sources for manual follow-up. Confirm the invitation
with the university, especially for these cases.

## Review on 23 December 2026

Of 432 programmes, 320 have a verified policy or schedule and 106 have
no published programme-specific decision. The other six have unresolved
details. An applicant's invitation remains the source for the final time,
format and required preparation.

| Programme | What to check |
| --- | --- |
| [JS4202](https://ug.bschool.cuhk.edu.hk/admission-faqs/) | CUHK Business School limits invitations to Band A applicants. Admission without an invitation is possible. The [schedule](https://ug.bschool.cuhk.edu.hk/jupas-admissions-interviews/) still refers to 2026. |
| [JS4329](https://spe.cuhk.edu.hk/programmes/bachelor-of-education-in-physical-education-exercise-science-and-health-js4329/) | The department requires an interview and skills test. The [handbook](https://admission.cuhk.edu.hk/wp-content/uploads/2026/10/Useful-Information-for-JUPAS-Applicants-2027.pdf#page=4) describes conditional tests. Follow the department's invitation. |
| [JS6028](https://www.jupas.edu.hk/en/programme/hku/JS6028/) | Prepare the compulsory take-home Creative Design Response. [HKU](https://www.arch.hku.hk/programmes/dla/bachelor-of-arts-in-landscape-studies/admissions/) discusses other creative samples separately. Look for the faculty email if adding this choice during a mid-year change. |
| [JS9520](https://admissions.hkmu.edu.hk/ug/jupas-interview/) | The HKMU schedule gives 45 minutes for the interview. The [calculator](https://admissions.hkmu.edu.hk/ug/jupas/) gives an hour. |
| [JSSU66 and JSSU67](https://admissions.hkmu.edu.hk/ug/jupas-interview/) | Prepare for the group interview and written test. The [calculator](https://admissions.hkmu.edu.hk/ug/jupas/) mentions only the interview. |

The [HKEAA timetable](https://www.hkeaa.edu.hk/DocLibrary/Circulars/HKDSE/HKDSE_Exam_Circular_No8_2027_Examination_Timetable_and_Date_of_Release_of_Results_E.pdf#page=2)
tentatively places results on 14 July 2027. Prefer explicit before/after
columns. Keep an unspecified July or continuous June–July range unclassified.
Use `both` only for separate rounds on each side of release. Review date rules
in `scripts/extraction/selection_2027.py` if the calendar changes.

## HKUST Business School

The [school's JUPAS FAQ](https://bmundergrad.hkust.edu.hk/admissions/faqs/jupas)
distinguishes the five business programmes with compulsory, assessed interviews
(JS5313, JS5331, JS5332, JS5814 and JS5822) from eight other business choices.
The calculator shows the academic score. Interview performance and discretionary
bonuses depend on the school's assessment.

JUPAS lists May and June 2027 activities for selected Band A applicants to
[JS5300](https://www.jupas.edu.hk/en/programme/hkust/JS5300/),
[JS5311](https://www.jupas.edu.hk/en/programme/hkust/JS5311/),
[JS5312](https://www.jupas.edu.hk/en/programme/hkust/JS5312/),
[JS5314](https://www.jupas.edu.hk/en/programme/hkust/JS5314/),
[JS5315](https://www.jupas.edu.hk/en/programme/hkust/JS5315/),
[JS5316](https://www.jupas.edu.hk/en/programme/hkust/JS5316/),
[JS5317](https://www.jupas.edu.hk/en/programme/hkust/JS5317/) and
[JS5318](https://www.jupas.edu.hk/en/programme/hkust/JS5318/).
Record the activity window in the programme notes. Only an explicit
interview date qualifies for the interview filter. For these eight choices
the school can award bonuses for participation, achievements or a personal
statement if the programme remains in the applicant's final Band A.

## Refresh and verify

From the repository root, stage the online tables and compare the snapshots.
Update the HKMU calculator archive first if its asset has changed.

```bash
PY=~/miniconda3/envs/jupascal/bin/python
"$PY" scripts/extraction/collect_selection_2027.py
diff -u 'Reference(2027)/Selection/schedules.json' build/jupas-2027/Selection/schedules.json
```

After checking differences, copy the reviewed file into this directory.
Run `npm run review:2027 -- --record-institutions` to record the reviewed
archive, then regenerate the candidate with `npm run data:2027`.
The collector also accepts `--local DIR` with saved `hku.html`, `eduhk.html`,
`hkbu.html`, `polyu.html`, `polyu1.html` onwards, and `hkmu-js.txt`.
Review the CityUHK and programme notices separately. Test against the current
archive and build using the offline JUPAS roster and detail files.

```bash
"$PY" -m unittest discover -s scripts/extraction -p test_selection_2027.py
JUPAS_OFFLINE=1 "$PY" scripts/extraction/selection_2027.py
```
