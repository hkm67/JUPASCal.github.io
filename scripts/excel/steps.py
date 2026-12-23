"""
Composable scoring steps for the 計分版 engine.

The engine row is built by a small pipeline of reusable STEP emitters:

    convert (pick scale row) -> weight (K:T) -> select (BH:BQ, AF:AO, AP:AY)
                                                             -> aggregate (J)

Most programmes reuse the DEFAULT steps. Weird calculation methods override a
single step (see resolve_recipe). Steps write cells over the fixed engine-row
column layout in layout.ENGINE_SLOTS. See BUILD_PLAN.md "Engine architecture".
"""
from __future__ import annotations
import json
from layout import CSD_SUBJECT, ENGINE_SLOTS, INST_SCALE_ROW, REGISTRY_JSON

# Category-A subjects = the inputtable elective vocabulary. A weighted subject
# outside this set (Cat-C language, Cat-B/SSSDP vocational) can't be entered in
# an elective slot, so it's correctly excluded from the conditional — and NOT a
# coverage warning. Only a Cat-A subject missing an EN→ZH is a real gap.
with open(REGISTRY_JSON, encoding="utf-8") as registry:
    _subjects = json.load(registry)
CATEGORY_A = set(_subjects["category_a"])
CATEGORY_C = set(_subjects["category_c"])

# The no-bonus linear scale row (無加分制) — used by SSSDP and as the override for
# the `medicine_conversion_scale` exception (5**=7 linear).
LINEAR_SCALE_ROW = 13

# EN canonical subject name -> 選單 Chinese name (the elective slots hold ZH names
# from 主頁). subjects.canonical.json is English-only, so this is the bridge.
# Coverage is checked at build time; any missing elective is logged.
EN_TO_ZH = {
    "Physics": "物理", "Chemistry": "化學", "Biology": "生物",
    "Economics": "經濟", "Geography": "地理", "Music": "音樂",
    "Physical Education": "體育", "History": "歷史", "Chinese History": "中國歷史",
    "Visual Arts": "視覺藝術", "Integrated Science": "綜合科學",
    "Combined Science: Physics + Chemistry": "組合科學(物理、化學)",
    "Combined Science: Biology + Chemistry": "組合科學(生物、化學)",
    "Combined Science: Biology + Physics": "組合科學(物理、生物)",
    "Chinese Literature": "中國文學", "Literature in English": "英語文學",
    "Tourism and Hospitality Studies": "旅遊與款待",
    "Ethics and Religious Studies": "倫理與宗教",
    # The two DSE Technology and Living strands are DISTINCT subjects (separate
    # papers, canonical vocabulary lists both) and CAN carry different programme
    # weights (e.g. PolyU JS3050: Fashion ×10, Food Science ×7) — so they MUST get
    # distinct ZH slot names, else the engine can't tell which strand was taken and
    # mis-weights it. ZH strings match the app (src/lib/strings.ts). No plain
    # "Technology and Living": it is not a canonical Cat-A subject.
    "Technology and Living (Food Science and Technology)": "科技與生活（食品科學與科技）",
    "Technology and Living (Fashion, Clothing and Textiles)": "科技與生活（時裝、成衣及紡織）",
    "Information and Communication Technology": "資訊及通訊科技",
    "Design and Applied Technology": "設計與應用科技",
    "Health Management and Social Care": "健康管理與社會關懷",
    "Business, Accounting and Financial Studies": "企業、會計與財務概論",
}

# Standard scoring slots in engine column order. Programmes awarding CSD
# points also include the pass/fail result when ranking subjects.
SCORING_SLOTS = ["chi", "eng", "math", "m1m2", "x1", "x2", "x3", "x4", "lang"]
ELECTIVE_SLOTS = ["x1", "x2", "x3", "x4"]

METHOD_N = {"best5": 5, "best4": 4, "best6": 6}

# core subject canonical name -> slot (for required-subject flags)
CORE_SUBJECT_SLOT = {
    "Chinese Language": "chi", "English Language": "eng",
    CSD_SUBJECT: "csd",
    "Mathematics (Compulsory Part)": "math", "Mathematics Compulsory Part": "math",
    "Mathematics Extended Part (Module 1)": "m1m2",
    "Mathematics Extended Part (Module 2)": "m1m2",
    "Mathematics Extended Part (Module 1 or 2)": "m1m2",
}


# --- convert step ------------------------------------------------------------
def scale_row(prog):
    """Which grade-scale row this programme converts on (references 計分版 rows
    3-13, kept shell). Default = institution scale; medicine uses linear."""
    constraints = {c.get("type") for c in (prog.raw.get("calculation_constraints") or [])
                   if isinstance(c, dict)}
    if "medicine_conversion_scale" in constraints:
        return LINEAR_SCALE_ROW
    return prog.scale_row


# --- weight step -------------------------------------------------------------
def _elective_weight_formula(slot_col, elective_weights, warn):
    """A per-slot conditional weight: IF(OR(slotZH=…), w, 1), grouped by weight.
    slot_col e.g. 'P'; the slot's subject name is at f'{slot_col}1'."""
    if not elective_weights:
        return 1
    by_w = {}
    for subj, w in elective_weights.items():
        zh = EN_TO_ZH.get(subj)
        if zh is None:
            if subj in CATEGORY_A:  # real inputtable gap — must not silently drop
                warn(f"no EN→ZH for Cat-A elective {subj!r}")
            continue  # Cat-B/C & vocational: not inputtable electives — skip

        by_w.setdefault(float(w), []).append(zh)
    if not by_w:
        return 1
    ref = f"{slot_col}1"
    # nest heaviest weight outermost
    expr = "1"
    for w in sorted(by_w):
        cond = "OR(" + ",".join(f'{ref}="{zh}"' for zh in by_w[w]) + ")"
        expr = f"IF({cond},{w:g},{expr})"
    return "=" + expr


def emit_weights(ws, r, prog, warn):
    """weight step (default): cores from core_weights; electives subject-
    conditional; languages use their programme's published multiplier."""
    cw = prog.core_weights
    ws[f"K{r}"] = cw.get("chi", 1)
    ws[f"L{r}"] = cw.get("eng", 1)
    ws[f"M{r}"] = cw.get("math", 1)
    # M1/2 weight is module-specific for a few programmes (M1 weight ≠ M2 weight);
    # 主頁!$D$12 (M1/M2 selector) picks which. A no-op where M1 == M2 (most programmes).
    sw = prog.subject_weights
    m1w = sw.get("Mathematics Extended Part (Module 1)", 1)
    m2w = sw.get("Mathematics Extended Part (Module 2)", 1)
    ws[f"O{r}"] = m1w if m1w == m2w else f'=IF(主頁!$D$12="M2",{m2w:g},{m1w:g})'
    for slot in ELECTIVE_SLOTS:
        col = ENGINE_SLOTS[slot][0]
        ws[f"{col}{r}"] = _elective_weight_formula(col, prog.elective_weights, warn)
    # Dense programmes (PolyU) use the lowest Category A tier for languages
    # without an explicit weight. Other institutions default to one.
    academic = [sw[s] for s in CATEGORY_A if s in sw]
    fallback = min(academic) if len(academic) >= 0.6 * len(CATEGORY_A) else 1
    language_weights = {sw.get(s, fallback) for s in CATEGORY_C}
    if len(language_weights) != 1:
        raise ValueError(f"{prog.code}: languages require different weights")
    ws[f"T{r}"] = language_weights.pop()


# best-of helper regions (8 slots each: chi,eng,math,m1m2,x1,x2,x3,x4). Two regions
# support up to two helper-needing rules per programme; M1/2-only rules need none.
BEST_OF_REGIONS = [
    ["BR", "BS", "BT", "BU", "BV", "BW", "BX", "BY"],
    ["CQ", "CR", "CS", "CT", "CU", "CV", "CW", "CX"],
]
_POOL_CORE_SLOT = {
    "Chinese Language": "chi", "English Language": "eng",
    "Mathematics (Compulsory Part)": "math", "Mathematics Compulsory Part": "math",
}
_CORE_COL = {"chi": "K", "eng": "L", "math": "M"}


def _pool_members(subjects):
    """(core slot names in pool, pool has M1/M2?, [elective ZH names])."""
    cores = [_POOL_CORE_SLOT[s] for s in subjects if s in _POOL_CORE_SLOT]
    has_m = any("Module" in s for s in subjects)
    zh = [EN_TO_ZH[s] for s in subjects if s in EN_TO_ZH]
    return cores, has_m, zh


def _slot_winner(r, keys, i):
    rng = f"${keys[0]}{r}:${keys[-1]}{r}"
    return f"AND({keys[i]}{r}>0,MATCH(MAX({rng}),{rng},0)={i + 1})"


def _emit_named_electives(ws, r, sr, rules):
    """CityU JS1050–53: claim one science, then one *remaining* elective.
    JS1053 gives Economics/BAFS priority over the lower-weight fallback.
    Keep each position in one helper range, with a +100 priority offset
    (well above 8.5 points). These ranking keys never enter the score.
    """
    first, *second = rules
    if (len(second) not in (1, 2) or any(rule["slot"] != "elective-2" for rule in second)
            or any(rule["count"] != 1 for rule in rules)):
        raise ValueError("Unexpected named elective slot layout")
    cols = ("O", "P", "Q", "R", "S")
    first_keys, second_keys = [region[3:] for region in BEST_OF_REGIONS]

    def rank(rule, col, priority=0):
        _, has_m, zh = _pool_members(rule["subjects"])
        if col == "O":
            matches = f'G{r}="v"' if has_m else "FALSE"
        else:
            matches = "OR(" + ",".join(f'{col}1="{name}"' for name in zh) + ")"
        # Remove the template's tiny slot offsets. MATCH picks the first tie.
        return f"IF(AND({matches},{col}${sr}>0.5),{priority}+ROUND({col}${sr},6),0)"

    for i, col in enumerate(cols):
        ws[f"{first_keys[i]}{r}"] = "=" + rank(first, col)
        claimed = _slot_winner(r, first_keys, i)
        key = rank(second[-1], col)
        weight = f"{second[-1]['weight']:g}"
        if len(second) == 2:
            key = f"MAX({rank(second[0], col, 100)},{key})"
            weight = f"IF({second_keys[i]}{r}>100,{second[0]['weight']:g},{weight})"
        ws[f"{second_keys[i]}{r}"] = f"=IF({claimed},0,{key})"
        ws[f"{col}{r}"] = f"=IF({claimed},{first['weight']:g},IF({_slot_winner(r, second_keys, i)},{weight},1))"


def emit_best_of(ws, r, prog, sr, warn):
    """weight-step OVERRIDE (best_of_weights): the best `count` subjects of a pool
    get `weight`; the rest keep their default weight. The pool can span cores
    (Chi/Eng/Math), M1/2 and electives. Helper cells hold each candidate slot's
    unweighted converted grade (0 if not in the pool); a slot wins if its helper
    is in the pool's top-`count`. M1/2-only pools are trivial (one module taken)."""
    rules = prog.best_of_weights
    if rules and rules[0].get("slot") == "elective-1":
        _emit_named_electives(ws, r, sr, rules)
        return
    region = 0
    for rule in rules:
        cnt, w = rule.get("count", 1), rule.get("weight", 1)
        cores, has_m, zh = _pool_members(rule.get("subjects", []))
        if not cores and not zh:                    # M1/2-only pool
            ws[f"O{r}"] = max(prog.core_weights.get("m1m2", 1), w)
            continue
        if region >= len(BEST_OF_REGIONS):
            warn(f"{prog.code}: >2 best_of helper rules unhandled")
            continue
        H = BEST_OF_REGIONS[region]; region += 1
        rng = f"${H[0]}{r}:${H[7]}{r}"
        for i, slot in enumerate(("chi", "eng", "math")):
            ws[f"{H[i]}{r}"] = f"={_CORE_COL[slot]}${sr}" if slot in cores else 0
        ws[f"{H[3]}{r}"] = f"=O${sr}" if has_m else 0
        for k, col in enumerate(("P", "Q", "R", "S")):
            cond = "OR(" + ",".join(f'{col}1="{z}"' for z in zh) + ")" if zh else "FALSE"
            ws[f"{H[4 + k]}{r}"] = f"=IF({cond},{col}${sr},0)"

        def win(hc):
            # A tie at the boundary must not award extra multipliers. Count
            # earlier identical scores to choose the first eligible slot.
            cell = f"{hc}{r}"
            return (f"AND({cell}>0.5,RANK({cell},{rng},0)+"
                    f"COUNTIF(${H[0]}{r}:{cell},{cell})-1<={cnt})")

        # weight = MAX(default, best_of-if-winner) — best_of only lifts, never lowers
        # a subject already weighted higher by subject_weights (mirrors calculator.ts).
        cw = prog.core_weights
        for i, slot in enumerate(("chi", "eng", "math")):
            if slot in cores:
                ws[f"{_CORE_COL[slot]}{r}"] = f"=MAX({cw.get(slot, 1):g},IF({win(H[i])},{w:g},0))"
        if has_m:
            ws[f"O{r}"] = f"=MAX({cw.get('m1m2', 1):g},IF({win(H[3])},{w:g},0))"
        for k, col in enumerate(("P", "Q", "R", "S")):
            if zh:
                default = _elective_weight_formula(col, prog.elective_weights, lambda m: None)
                dexpr = (default[1:] if isinstance(default, str) and default.startswith("=")
                         else f"{default:g}")
                ws[f"{col}{r}"] = f"=MAX({dexpr},IF({win(H[4 + k])},{w:g},0))"


def _maths_as_one_keep(prog):
    """For maths_m1m2_as_one: which of Math/M1·2 to keep — 'm12', 'math', or None
    (keep the higher at runtime). A compulsory subject forces its side."""
    cons = prog.raw.get("calculation_constraints") or []
    if not any(c.get("type") == "maths_m1m2_as_one" for c in cons if isinstance(c, dict)):
        return False, None
    comp = next((c for c in cons if isinstance(c, dict) and c.get("type") == "compulsory_subjects"), None)
    csubs = (comp or {}).get("subjects", []) or []
    if any("Module" in s for s in csubs):
        return True, "m12"
    if any("Compulsory" in s for s in csubs):
        return True, "math"
    return True, None


# Row 13 is shared with CUHK Medicine and uses that school's language table.
# Match the decoded grade in AG11 to the actual 2026 policy (categoryC.ts).
# The template decodes Korean levels as 6..3 and groups Urdu A, A+ and A++.
_LANGUAGE_LEVELS = ("C2", "C1", "B2", "B1", "A2", "N1", "N2", "N3", "6", "5", "4", "3",
                    "A", "B++", "B+", "B", "C", "D", "E")
_HKMU_LANGUAGE_POINTS = (7, 6, 5, 4, 3, 7, 5, 4, 7, 6, 5, 4, 7, 6, 5, 5, 4, 3, 2)
_SHUE_YAN_LANGUAGE_POINTS = (2, 2, 2, 0, 0, 2, 2, 0, 2, 2, 2, 0, 2, 2, 2, 2, 2, 0, 0)
# The legacy approximate LOOKUP confuses C2 with B1, omits Urdu and uses
# a separate CUHK Medicine table. Both score and entry use the exact level.
_LANGUAGE_POINTS = {
    "CityU": (7, 5.5, 4, 3, 3, 7, 5.5, 4, 7, 5.5, 4, 3, 7, 5.5, 5.5, 4, 4, 3, 3),
    "LingU": (7, 7, 6, 5, 4, 7, 5, 4, 7, 6, 5, 4, 7, 6, 5, 4, 3, 2, 1),
    "HKUST": (8.5, 7, 5.5, 4, 3, 8.5, 5.5, 3, 8.5, 5.5, 4, 3, 7, 5.5, 4, 3, 3, 2, 1),
    "HKMU": _HKMU_LANGUAGE_POINTS,
    "EdUHK": _HKMU_LANGUAGE_POINTS,
    "PolyU": (8.5, 7, 5.5, 4, 3, 8.5, 5.5, 3, 8.5, 7, 4, 3, 7, 5.5, 5.5, 4, 3, 2, 2),
    "HKBU": (7, 7, 5.5, 5.5, 4, 7, 5.5, 4, 7, 5.5, 5.5, 4, 7, 5.5, 4, 4, 2.5, 2.5, 1),
    "HKU": (8.5, 8.5, 7, 5.5, 4, 8.5, 7, 4, 8.5, 7, 5.5, 4, 8.5, 7, 5.5, 4, 3, 2, 1),
}


def language_points(prog, sheet=""):
    """Converted points for one valid Category C result."""
    if prog.inst_xlsx == "CUHK":
        # CUHK's 2026 handbook pp. 1 and 10 gives C2 / N1 / Grade 6 /
        # Urdu A the 5* rate and the next band the 5 rate. They are 6
        # and 5 for JS4501/02, compared with 7 and 5.5 elsewhere.
        scale = prog.raw["score_conversion_table"]["category_a"]
        top, second = scale["5*"], scale["5"]
        points = (top, second, 4, 3, 3, top, second, 4, top, second, 4, 3,
                  top, second, second, second, 4, 3, 3)
    elif prog.inst_xlsx in _LANGUAGE_POINTS:
        points = _LANGUAGE_POINTS[prog.inst_xlsx]
    elif prog.code.startswith(("JSSU", "JSSA", "JSSV", "JSST")):
        points = _HKMU_LANGUAGE_POINTS
    elif prog.code.startswith("JSSY"):
        points = _SHUE_YAN_LANGUAGE_POINTS
    elif prog.inst_xlsx == "SSSDP":
        table = prog.raw["score_conversion_table"].get("category_c", {})
        points = [table.get(level, 0) for level in _LANGUAGE_LEVELS]
    else:
        raise ValueError(f"{prog.code}: no language conversion for {prog.inst_xlsx}")
    grades = ",".join(f'"{level}"' for level in _LANGUAGE_LEVELS)
    scores = ",".join(f"{point:g}" for point in points)
    return f"IFERROR(CHOOSE(MATCH({sheet}$AG$11,{{{grades}}},0),{scores}),0)"


# --- weighted-score cells (given weights + scale row) ------------------------
def emit_weighted(ws, r, sr, prog):
    """V:AE = scaleRow × weight, with M1/2 gated by G ('v') and lang by H ('E').

    maths_m1m2_as_one: only ONE of Math / M1·2 may count — zero the other's
    weighted score so the Best-N picks a replacement (mirrors calculator.ts)."""
    # Preserve the template's 1/0 CSD flag for entry checks. THEi requires
    # its converted score. Shue Yan and Tung Wah may select it in Best 5.
    scale = prog.raw["score_conversion_table"]["category_a"]
    csd_points = scale.get("A", 0)
    slots = tuple(ENGINE_SLOTS) if csd_points else SCORING_SLOTS

    def base(col):
        value = f"{col}${sr}"
        # Level 1 receives no points under some 2025 comparison tables.
        # Keep the original grade available to the separate entrance checks.
        return f"IF({value}>1.5,{value},0)" if scale.get("1") == 0 else value

    as_one, keep = _maths_as_one_keep(prog)
    mathraw = f"{base('M')}*M{r}"
    m12g = f'IF(G{r}="v",{base("O")}*O{r},0)'
    language = f'IF(H{r}="E",{language_points(prog)}*T{r},0)'
    if any(c["type"] == "best_of_math_extended_or_category_c"
           for c in prog.raw["calculation_constraints"]):
        # HKU footnote a. Zero the lower contribution before selecting the
        # main subjects and the bonus. Resolve a tie in favour of the module.
        m12g, language = (f"IF({m12g}>={language},{m12g},0)",
                          f"IF({m12g}<{language},{language},0)")
    for slot in slots:
        wcol, vcol, *_ = ENGINE_SLOTS[slot]
        if slot == "csd":
            ws[f"{wcol}{r}"] = prog.core_weights.get("csd", 1)
            ws[f"{vcol}{r}"] = f"={wcol}${sr}*{csd_points:g}*{wcol}{r}"
        elif slot == "math":
            if not as_one or keep == "math":
                ws[f"{vcol}{r}"] = f"={mathraw}"
            elif keep == "m12":                    # drop Math only if M1/2 counts
                ws[f"{vcol}{r}"] = f"=IF({m12g}>0.5,0,{mathraw})"
            else:                                   # keep the higher of the two
                ws[f"{vcol}{r}"] = f"=IF({m12g}>{mathraw},0,{mathraw})"
        elif slot == "m1m2":
            if not as_one or keep == "m12":
                ws[f"{vcol}{r}"] = f"={m12g}"
            elif keep == "math":                    # drop M1/2 only if Math counts
                ws[f"{vcol}{r}"] = f"=IF({mathraw}>0.5,0,{m12g})"
            else:
                ws[f"{vcol}{r}"] = f"=IF({mathraw}>={m12g},0,{m12g})"
        elif slot == "lang":
            ws[f"{vcol}{r}"] = f"={language}"
        else:
            ws[f"{vcol}{r}"] = f"={base(wcol)}*{wcol}{r}"
    return slots


# max_weighted rank-key helpers (reuse CB:CJ — max_weighted progs aren't HKUST)
MAX_WEIGHT_HELPER = ["CB", "CC", "CD", "CE", "CF", "CG", "CH", "CI", "CJ"]


def emit_max_weighted(ws, r, prog, sr, limit):
    """max_weighted_subjects: only the `limit` highest-weighted PRESENT subjects
    keep their weight. The rest count at ×1. JS4601 ranks the weighted
    contributions first, breaking ties by multiplier. Runs after emit_weighted
    (and best_of) so it sees the final weights in K:T."""
    rng = f"$CB{r}:$CJ{r}"
    # JS4601 can score a language without accepting it for entry. The
    # cap must preserve the exact language conversion from emit_weighted.
    bases = {slot: language_points(prog) if slot == "lang" else f"{ENGINE_SLOTS[slot][0]}${sr}"
             for slot in SCORING_SLOTS}
    by_points = any(c.get("type") == "max_weighted_subjects" and c.get("order") == "weighted_score"
                    for c in prog.raw["calculation_constraints"])
    for i, slot in enumerate(SCORING_SLOTS):
        wc = ENGINE_SLOTS[slot][0]
        ranking = (f"ROUND({wc}{r}*{bases[slot]},6)*1000+{wc}{r}"
                   if by_points else f"{wc}{r}*1000+{bases[slot]}")
        ws[f"{MAX_WEIGHT_HELPER[i]}{r}"] = (
            f"=IF(AND({wc}{r}>1,{bases[slot]}>0.5),{ranking}-{i}*0.000001,-1)")
    for i, slot in enumerate(SCORING_SLOTS):
        wc, vc, *_ = ENGINE_SLOTS[slot]
        hk = f"{MAX_WEIGHT_HELPER[i]}{r}"
        capped = f"IF(AND({hk}>-1,{hk}>=LARGE({rng},{limit})),{wc}{r},1)"
        val = f"{bases[slot]}*({capped})"
        if slot == "m1m2":
            ws[f"{vc}{r}"] = f'=IF(G{r}="v",{val},0)'
        elif slot == "lang":
            ws[f"{vc}{r}"] = f'=IF(H{r}="E",{val},0)'
        else:
            ws[f"{vc}{r}"] = f"={val}"


# --- select step (required flags + boost + Best-N mask) ----------------------
# CK counts empty reserved positions. CL:CP rank m1m2 and the four electives.
COMP_POOL_HELPER = ["CL", "CM", "CN", "CO", "CP"]


def emit_required(ws, r, prog, sr):
    """BH:BQ required-subject flags. Handles:
    - compulsory_subjects CORE (Chi/Eng/Math/M1·2) → static flag.
    - compulsory_subjects ELECTIVES (e.g. must include Chemistry) → conditional
      flag on whichever elective slot holds that subject.
    - compulsory_subject_pool (best `count` from a pool must be included) → a
      helper (CL:CP) forces the best-`count` pool members' slots.
    Return a cell reference for any reserved positions left empty by the pool.
    Other pools leave unused positions available for ordinary Best-N picks."""
    cons = prog.raw.get("calculation_constraints") or []
    core_req = set()
    elective_zh = set()                       # specific compulsory electives
    for c in cons:
        if isinstance(c, dict) and c.get("type") == "compulsory_subjects":
            for subj in (c.get("subjects") or []):
                slot = CORE_SUBJECT_SLOT.get(subj)
                if slot:
                    core_req.add(slot)
                elif EN_TO_ZH.get(subj):
                    elective_zh.add(EN_TO_ZH[subj])
    # Per-slot conditions. A module in a mixed pool must compete for a place.
    force = {c: [f'{c}1="{z}"' for z in sorted(elective_zh)] for c in ("P", "Q", "R", "S")}
    force["M"] = []
    force["O"] = []
    vacancies = []
    # compulsory_subject_pool → best `count` of the pool (one helper region)
    pool_used = False
    for c in cons:
        if not (isinstance(c, dict) and c.get("type") == "compulsory_subject_pool"):
            continue
        cores, has_m, zh = _pool_members(c["subjects"])
        if cores == ["math"] and has_m and not zh and c["count"] == 1:
            # JS6858 requires the better Maths result in addition to a
            # science. Compare the weighted scores, leaving CL:CP for science.
            force["M"].append(f"AND(X{r}>0.5,X{r}>=Z{r})")
            force["O"].append(f"Z{r}>X{r}")
            if c.get("reserve"):
                vacancies.append(f"IF(MAX(X{r},Z{r})>0.5,0,1)")
            continue
        if pool_used or cores or (not zh and not has_m):
            raise ValueError(f"{prog.code}: unsupported compulsory pool {c}")
        pool_used = True
        rules = prog.best_of_weights
        if rules and rules[0].get("slot") == "elective-1" and rules[0]["subjects"] == c["subjects"]:
            # Require exactly the science already claimed, even when grades tie.
            for k, col in enumerate(("P", "Q", "R", "S")):
                force[col].append(_slot_winner(r, BEST_OF_REGIONS[0][3:], k + 1))
            continue
        cnt = c.get("count", 1)
        rng = f"$CL{r}:$CP{r}"
        for i, slot in enumerate(("m1m2", *ELECTIVE_SLOTS)):
            col, value, *_ = ENGINE_SLOTS[slot]
            key = f"{COMP_POOL_HELPER[i]}{r}"
            if slot == "m1m2":
                member = "TRUE" if has_m else "FALSE"
            else:
                member = "OR(" + ",".join(f'{col}1="{z}"' for z in zh) + ")" if zh else "FALSE"
            # The weighted score already enforces the M1/M2 gate. Ignore
            # blank-slot offsets and use input order only to break equal scores.
            ws[key] = (f"=IF(AND({member},{value}{r}>0.5),"
                       f"ROUND({value}{r},6)-{i}*0.000001,0)")
            force[col].append(f"AND({key}>0,{key}>=LARGE({rng},{cnt}))")
        if c.get("reserve"):
            vacancies.append(f'MAX(0,{cnt}-COUNTIF({rng},">0"))')
    if vacancies:
        ws[f"CK{r}"] = "=" + "+".join(vacancies)
    # emit flags
    for slot in ENGINE_SLOTS:
        col, _, _, _, flag = ENGINE_SLOTS[slot]
        if slot in core_req:
            ws[f"{flag}{r}"] = True
        elif force.get(col):
            ws[f"{flag}{r}"] = "=OR(" + ",".join(force[col]) + ")"
    return f"$CK{r}" if vacancies else None


def emit_boost(ws, r, m1m2_excluded=False, polyu_scale_row=None, slots=SCORING_SLOTS):
    """AF:AO = +99 when the slot is required AND present (score > 0.5), forcing it
    into the Best-N ranking without polluting the sum. An ABSENT required subject
    is NOT force-selected. If m1m2_excluded (half-replacement), M1/2's boost is set
    very low so it never enters the Best-N ranking (its weighted Z is still kept
    for the half-replacement step)."""
    for i, slot in enumerate(slots):
        wcol, vcol, bcol, _, flagcol = ENGINE_SLOTS[slot]
        if m1m2_excluded and slot == "m1m2":
            ws[f"{bcol}{r}"] = -999
            continue
        # Tie-break for the Best-N ranking: earlier slot ⇒ higher, so ties in the
        # weighted score resolve in input order (chi,eng,math,m1/2,x1..) — matching
        # calculator.ts's stable sort. 1e-6 is far below any real score granularity
        # and far above the scale's ~1e-10 decimals (which collide after weighting).
        tie = (len(slots) - i) * 1e-6
        # Prefer a bonus-ineligible subject at the cutoff so a tied Level 3+
        # can earn PolyU's bonus. Bigger than slot offsets, below grade steps.
        priority = ""
        if polyu_scale_row:
            level = _polyu_level(slot, r, polyu_scale_row)
            priority = f"+IF({level}<=2.5,0.0001,0)"
        ws[f"{bcol}{r}"] = (f"=IF(AND({flagcol}{r}=TRUE,{vcol}{r}>0.5),"
                            f"{vcol}{r}+99,{vcol}{r})+{tie:.8f}{priority}")


def emit_mask(ws, r, n, m1m2_excluded=False, reserved=None, slots=SCORING_SLOTS):
    """AP:AY Best-N selection: TRUE if required AND present (score > 0.5), or if the
    boosted score is in the top-N of the boosted vector (> the (N+1)th largest).
    An absent required subject is NOT force-selected. If m1m2_excluded (half-
    replacement programmes), M1/2 never enters Best-N — it can only feed the
    half-replacement step in emit_aggregate."""
    boost_range = f"$AF{r}:$AO{r}"
    # A missing required subject can occupy a zero-point position. JS6688
    # reserves two places. With just one science, only four grades can count.
    cutoff = f"{n + 1}-{reserved}" if reserved else n + 1
    for slot in slots:
        _, vcol, bcol, mcol, flagcol = ENGINE_SLOTS[slot]
        if m1m2_excluded and slot == "m1m2":
            ws[f"{mcol}{r}"] = False
        else:
            ws[f"{mcol}{r}"] = (f"=AND({vcol}{r}>0.5,OR({flagcol}{r}=TRUE,"
                                f"{bcol}{r}>LARGE({boost_range},{cutoff})))")


# --- target-count + bonus (ported from src/lib/calculator.ts) -----------------
def get_target_count(prog):
    """Base subject count N (getTargetCount, id-based branch). bonus_7th counts 6,
    bonus_6th/additional counts 5 (the bonus is the extra subject)."""
    fid = prog.method_id
    cons = {c.get("type") for c in (prog.raw.get("calculation_constraints") or [])
            if isinstance(c, dict)}
    has_b6 = "bonus_6th" in cons or "additional_bonus_6th" in cons
    has_b7 = "bonus_7th" in cons
    if fid == "best4":
        return 4
    if fid == "best6" or has_b7:
        return 6
    if fid == "best5" or has_b6:
        return 5
    return 5


def get_bonus(prog):
    """(mode, rate) for the next-best bonus (calculator.ts). HKUST uses the BASE
    points of the best-base unselected subject; the others use the WEIGHTED best
    unselected. Returns (None, None) if no bonus."""
    cons = {c.get("type"): c for c in (prog.raw.get("calculation_constraints") or [])
            if isinstance(c, dict)}
    if "hkust_weighted_best" in cons:
        c = cons["hkust_weighted_best"]
        return "base", float(c.get("max_attainable_weighting", 5)) * float(c.get("bonus_percentage", 5)) / 100
    if "bonus_7th" in cons:
        return "weighted", float(cons["bonus_7th"].get("multiplier", 0.2))
    if "bonus_6th" in cons:
        return "weighted", float(cons["bonus_6th"].get("multiplier", 0))
    if "additional_bonus_6th" in cons:
        return "weighted_l3", 0.1  # PolyU sixth-subject bonus at converted level ≥ 3
    return None, None


# base-of-unselected helper columns (one per scoring slot), for the HKUST bonus
BASE_HELPER_COLS = ["CB", "CC", "CD", "CE", "CF", "CG", "CH", "CI", "CJ"]


def _polyu_level(slot, r, sr):
    # The language column contains a programme-specific conversion. Undo
    # its positive multiplier to compare the level on the same scale.
    wcol, vcol, *_ = ENGINE_SLOTS[slot]
    return f"IFERROR({vcol}{r}/{wcol}{r},0)" if slot == "lang" else f"{wcol}${sr}"


# --- aggregate step ----------------------------------------------------------
def emit_aggregate(ws, r, n, sr, mode=None, rate=None, half_replace=False):
    """J = masked weighted Best-N sum, plus a next-best bonus:
    - "weighted" (HKU/CUHK/PolyU 6th/7th): use the best unselected contribution.
      Empty reserved positions count towards the base, so the best unused
      subject can be the sixth graded result for a seventh-position bonus.
    - "base" (HKUST): `rate × MAX(base of unselected slots)`. Per slot a helper
      cell holds the unweighted points of an unused subject worth at least 3."""
    terms = f"SUMIF(AP{r}:AY{r},TRUE,V{r}:AE{r})"
    if mode in ("weighted", "weighted_l3"):
        # The masks already account for vacancies. Reading the original
        # contributions keeps the small ranking offsets out of the bonus.
        parts = []
        for slot in SCORING_SLOTS:
            wcol, vcol, _, mcol, _ = ENGINE_SLOTS[slot]
            threshold = f",{_polyu_level(slot, r, sr)}>2.5" if mode == "weighted_l3" else ""
            parts.append(f"IF(AND({mcol}{r}=FALSE,{vcol}{r}>0.5{threshold}),{vcol}{r},0)")
        terms += f"+{rate:g}*MAX({','.join(parts)})"
    elif mode == "base":   # HKUST — match UST_BONUS_MIN_BASE in calculator.ts
        for i, slot in enumerate(SCORING_SLOTS):
            wcol, _, _, mcol, _ = ENGINE_SLOTS[slot]
            ws[f"{BASE_HELPER_COLS[i]}{r}"] = f"=IF(AND({mcol}{r}=FALSE,{wcol}${sr}>=3),{wcol}${sr},0)"
        rng = f"{BASE_HELPER_COLS[0]}{r}:{BASE_HELPER_COLS[-1]}{r}"
        terms += f"+{rate:g}*MAX({rng})"
    if half_replace:
        # CUHK Medicine adds half of M1/M2 to five graded subjects. With
        # six, it can improve the weakest result, including a core subject.
        # CSD is an entry requirement and never fills a graded position.
        counted = f"COUNTIF(AP{r}:AY{r},TRUE)"
        candidates = []
        for slot in SCORING_SLOTS:
            if slot != "m1m2":
                _, value, _, mask, _ = ENGINE_SLOTS[slot]
                candidates.append(f"IF({mask}{r},{value}{r},999)")
        worst = f"MIN({','.join(candidates)})"
        terms += f"+IF({counted}={n - 1},Z{r}/2,IF({counted}={n},MAX(0,Z{r}-{worst})/2,0))"
    ws[f"J{r}"] = f"={terms}"


# --- recipe resolution -------------------------------------------------------
DEFAULT_METHODS = set(METHOD_N)
EXCEPTION_CONSTRAINTS = {  # constraints that need a non-default step (stage 3+)
    "best_of_weights", "max_weighted_subjects", "compulsory_subject_pool",
    "hkust_weighted_best", "bonus_6th", "bonus_7th", "additional_bonus_6th",
    "m1m2_half_replacement",
}


def recipe_exceptions(prog):
    """Return the set of exception features this programme needs beyond the
    default pipeline (so build_engine can log what still falls back to default)."""
    ex = set()
    if prog.method_id not in DEFAULT_METHODS:
        ex.add(f"method:{prog.method_id}")
    if prog.best_of_weights:
        ex.add("best_of_weights")
    for c in (prog.raw.get("calculation_constraints") or []):
        t = c.get("type") if isinstance(c, dict) else None
        if t in EXCEPTION_CONSTRAINTS:
            ex.add(t)
    return ex
