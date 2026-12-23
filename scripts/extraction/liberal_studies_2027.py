"""Previous HKDSE Liberal Studies results for 2027 entry.

Use the school and programme sitting rules as well as the JUPAS general
requirement. A qualifying result can stand in for CSD once. It never opens
a second elective slot. Only score a grade where the institution confirms it.
"""
import re

HKMU = "https://admissions.hkmu.edu.hk/ug/jupas/"
HKU = "https://admissions.hku.hk/apply/jupas"
HKUMED = "https://hkumed-ugadmissions.hku.hk/ug_programmes/bachelor-of-medicine-and-bachelor-of-surgery/"
LINGNAN = ("https://www.ln.edu.hk/admissions/ug/f/upload/629/3362/"
           "Admission%20Requirements_JUPAS%20%28UG%20Website%29%2026-27.pdf#page=2")
POLYU = "https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-general-entrance-requirements"
TWC = "https://www.twc.edu.hk/en/Administration_Units/reg/our_service/prospective_students/admission_requirement"
SSSDP = {
    "JSSA": "https://www.sfu.edu.hk/en/admission/admission/sssdp-undergraduate-programmes-year-1-entry-/index.html",
    "JSSC": "https://www.chuhai.edu.hk/en/hkdse-students",
    "JSSH": "https://admission.hsu.edu.hk/undergraduate-admissions/year-1-entry/hkdse-sssdp/entrance-requirements/",
    "JSSW": "https://www.uowchk.edu.hk/study-at-uowchk/admission-requirements/",
    "JSSY": "https://uao.hksyu.edu/en/qualifications/dse",
}

# The general minimum often appears below a separate programme note. A
# changed inclusion/exclusion must trigger review even if the subject name
# remains on the page. The common HKMU and SSSDP template gives exam codes.
JUPAS_CLAUSES = {
    "CityUHK": ("Liberal Studies would be used as the alternative",),
    "CUHK": ("Level 2 or above", "LS level will not be considered in the calculation"),
    "EdUHK": ("Level 2 or above", "will be included in the admission score calculation"),
    "HKBU": ("Liberal Studies subject would not be given any score",),
    "HKMU": ("A040", "A045"),
    "HKU": ("Level 2 in Liberal Studies", "will be considered in lieu of Citizenship and Social Development"),
    "HKUST": ("Liberal Studies will not be considered in the admissions score calculation",),
    "LingnanU": ("Level 2 or above in Liberal Studies",),
    "PolyU": ("have not taken", "would not be included in the admission score calculation"),
    "SSSDP": ("A040", "A045"),
}


def _hku(code, programme, policy):
    # The HKU calculator scores LS as a core grade, but its inputs do not
    # include the years of the results. Apply the programme's sitting limits
    # separately. HKDSE Liberal Studies was last examined in 2023.
    rule = programme.get("entry_retake", programme.get("retake")) or {}
    window = rule.get("consideration", "")
    policy["source"] = HKU
    if code == "JS6626" and rule.get("excludes_repeaters") and window == "Results in year 2027 only":
        policy.update(source=HKUMED, accepts_for_csd=False,
                      note="HKUMed requires a first attempt in 2027 for MBBS (DMS), subject to approval.")
    elif code == "JS6133" and window == "Results in year 2027 only":
        policy.update(accepts_for_csd=False, review_required=True, source=programme["jupas_url"],
                      note="The ordinary route requires 2027 results. Earlier sittings may receive individual review.")
    elif re.fullmatch(r"(?:Best|Latest) results in year (?:2026 and 2027|2025, 2026 and 2027|"
                      r"2025 and 2027, or 2026 and 2027)", window):
        policy.update(accepts_for_csd=False, review_required=True, source=rule["source"],
                      note=f"{window}. This excludes the last Liberal Studies sitting in 2023. "
                           "Ask HKU whether an exception applies for the CSD requirement.")
    elif window == "Best results in 2 or more sittings of HKDSE":
        policy.update(counts_for_score=True)
    elif re.fullmatch(r"Best results in the latest [23] sittings of HKDSE"
                      r"(?:, one of which should include the year of admission \( i\.e\. 2027\))?", window):
        policy.update(counts_for_score=True, review_required=True,
                      note=f"{window}. Only use Liberal Studies if the sitting falls within this limit.")
    else:
        raise ValueError(f"{code}: review HKU's Liberal Studies sitting policy {window!r}")


def policy_for(code, programme):
    """Return a policy for a native 2027 programme record, without mutating it."""
    institution = programme["institution"]
    source = programme["jupas_url"]
    requirements = " ".join(programme["jupas_requirements"]["raw_text"].split())
    clauses = ("Liberal Studies", *JUPAS_CLAUSES.get(institution, ()))
    if any(clause not in requirements for clause in clauses) or not source.rstrip("/").endswith("/" + code):
        raise ValueError(f"{code}: review the JUPAS Liberal Studies requirement")
    policy = dict(min_grade="2", accepts_for_csd=True, counts_for_score=False, source=source)
    if institution == "HKU":
        _hku(code, programme, policy)
    elif institution in ("PolyU", "LingnanU"):
        policy.update(source=POLYU if institution == "PolyU" else LINGNAN, only_if_csd_not_taken=True,
                      note="Liberal Studies can substitute only if the applicant has not subsequently taken CSD.")
    elif institution == "EdUHK":
        policy["counts_for_score"] = True
        if code == "JS8507":
            policy["note"] = "Liberal Studies or CSD may fill one of the three other subjects, once only."
    elif institution == "HKMU" or code.startswith("JSSU"):
        # HKMU's interactive calculator, Programme Entrance Requirements
        # notes (including SU40/SU50), and its higher-of-CSD/LS score step.
        policy.update(source=HKMU, counts_for_score=True,
                      note="HKMU counts the higher of Liberal Studies and CSD once. Attained CSD earns 2 points.")
    elif institution == "SSSDP":
        provider = code[:4]
        if provider == "JSST":
            # TWC's degree admissions notes explicitly treat LS 2+ as
            # Attained CSD, which the same page values at two points.
            policy.update(source=TWC, score_as_csd=True,
                          note="Tung Wah College treats a qualifying result as Attained CSD worth 2 points.")
        elif provider == "JSSC":
            policy["source"] = SSSDP[provider]  # The four scored subjects exclude CSD.
        elif provider == "JSSV":
            policy.update(source="https://www.vtc.edu.hk/admission/en/admission-s6/", counts_for_score=True,
                          note="VTC counts the higher of Liberal Studies and CSD once. Attained CSD earns 2 points.")
        elif provider in SSSDP:
            policy.update(source=SSSDP[provider], review_required=True,
                          note="A previous Liberal Studies result may satisfy the CSD requirement. "
                               "Its contribution to the admission score is unconfirmed and excluded.")
        else:
            raise ValueError(f"{code}: unknown SSSDP provider for Liberal Studies")
    elif institution == "CityUHK":
        policy["source"] = "https://www.jupas.edu.hk/f/page/13806/CityUHK_2026.pdf#page=11"
    elif institution not in ("CUHK", "HKBU", "HKUST"):
        raise ValueError(f"{code}: unknown institution for Liberal Studies")
    return policy
