"""Compile the archived HKUST formula steps into the 2026 engine rows.

Two fixed cores leave three ordered pools and a conditional sixth subject.
For each candidate, keep the best allocation for every subset of these four
positions. Each transition reads only the preceding candidate's results,
so one subject cannot fill two positions. Helpers follow the shared columns.
"""
import json
from itertools import count
from pathlib import Path

from openpyxl.utils.cell import column_index_from_string, get_column_letter

from layout import ENGINE_SLOTS, REGISTRY_JSON
from steps import CORE_SUBJECT_SLOT, ELECTIVE_SLOTS, EN_TO_ZH, SCORING_SLOTS, get_bonus, language_points


_ELECTIVES = json.loads(Path(REGISTRY_JSON).read_text(encoding="utf-8"))["category_a"]
_NAMES = ",".join(f'"{EN_TO_ZH[name]}"' for name in _ELECTIVES)
_MODULES = ("Mathematics Extended Part (Calculus and Statistics) - Module 1",
            "Mathematics Extended Part (Algebra and Calculus) - Module 2")

# The archived calculator rounds each contribution, including the bonus,
# to cents before choosing the best allocation. Encode those cents above
# the tie-break digits so the selected subjects and displayed score agree.
# Four two-digit ranks below them break ties in TS subject order, then
# identify the winning weight for the All in One contribution cells.
# Even 3 × 17 + 4.25 points fits below 10^12 as an exact Excel integer.
_SHIFT = 100_000_000
_DIGITS = (1_000_000, 10_000, 100, 1)
_ABSENT = -100_000_000_000_000


def _pool_rates(step):
    allowed = set(step["subject_filter"])
    weights = {s: group["weight"] for group in reversed(step["weights"]) for s in group["subjects"]}
    if (allowed | weights.keys()) - set(_MODULES) - set(_ELECTIVES):
        raise ValueError(f"Unmapped 2026 HKUST pool: {step!r}")
    rates = {s: weights.get(s, 1) if not allowed or s in allowed else 0
             for s in (*_ELECTIVES, *_MODULES)}
    rates["core"] = int(not allowed)
    rates["lang"] = int(not allowed and "Category C" in step["eligible_categories"])
    return rates


def _rate_expr(slot, rates):
    if slot == "m1m2":
        a, b = (rates[name] for name in _MODULES)
        return f"{a:g}" if a == b else f'IF(主頁!$D$12="M2",{b:g},{a:g})'
    if slot == "lang":
        return str(rates["lang"])
    default = rates["core"]
    expr = str(default)
    if slot in ELECTIVE_SLOTS:
        col = ENGINE_SLOTS[slot][0]
        for name in _ELECTIVES:
            if rates[name] != default:
                expr = f'IF({col}$1="{EN_TO_ZH[name]}",{rates[name]:g},{expr})'
    return expr


def _rank_expr(slot, col):
    # Only one non-required core and one module can remain in the workbook.
    if slot in ELECTIVE_SLOTS:
        return f'IFERROR(80-MATCH({col}$1,{{{_NAMES}}},0),0)'
    return str({"m1m2": 88, "lang": 1}.get(slot, 90))


def _allocate(put, keys, entered, remaining):
    # All 2026 pools widen or stay unchanged. Each earlier fill consumes
    # exactly one eligible candidate from every subsequent pool. A missing
    # science slot stays empty, even when there are extra arts subjects.
    # Only the first n positions are visited with n remaining results.
    fills = []
    for j in range(3):
        eligible = "+".join(f"({subject_keys[j]}>0)" for subject_keys in keys.values())
        consumed = "+".join(fills) or "0"
        fills.append(put(f"--AND({remaining}>={j + 1},{eligible}>({consumed}))"))
    mask = put(f"{fills[0]}+2*{fills[1]}+4*{fills[2]}")

    previous = [0] + [_ABSENT] * 15
    for subject_keys in keys.values():
        current = [put("0")]
        for subset in range(1, 16):
            choices = [str(previous[subset])]
            for j, key in enumerate(subject_keys):
                if subset & (1 << j):
                    choices.append(f"{previous[subset ^ (1 << j)]}+{key}")
            current.append(put(f'MAX({",".join(choices)})'))
        previous = current
    # The archived calculator permutes all entered results. A zero for an
    # unfillable pool still occupies a position. For example, JS5101 admits
    # one science but has two science positions in the scoring formula.
    results = f"{previous[0]}:{previous[15]}"
    normal = f"INDEX({results},1,{mask}+1)"
    with_bonus = f"INDEX({results},1,{mask}+9)"
    winner = put(f"MAX({normal},IF({entered}>=6,{with_bonus},0))")
    return put(f"INT({winner}/{_SHIFT})"), [
        put(f"MOD(INT({winner}/{divisor}),100)") for divisor in _DIGITS
    ]


def _ordered(put, base, ranks, entered, remaining, pools, rate):
    if (len(pools) != 3
            or any(a[s] and not b[s] for a, b in zip(pools, pools[1:]) for s in a)):
        raise ValueError("Review changed 2026 HKUST pool layout")
    weights, keys = {}, {}
    for s in ranks:
        weights[s] = [put(_rate_expr(s, pool)) for pool in pools]
        weights[s].append(put(f"IF({base[s]}>=3,{rate:g},0)"))
        keys[s] = [
            put(f"IF(AND({base[s]}>0,{w}>0),ROUND({base[s]}*{w}*100,0)*{_SHIFT}"
                f"+{ranks[s]}*{digit},{_ABSENT})")
            for w, digit in zip(weights[s], _DIGITS)
        ]
    total, picks = _allocate(put, keys, entered, remaining)
    chosen = {}
    for s in ranks:
        expr = "0"
        for pick, weight in zip(picks, weights[s]):
            expr = f"IF(AND({pick}>0,{ranks[s]}={pick}),{weight},{expr})"
        chosen[s] = expr
    return total, chosen


def emit_hkust(ws, r, prog, sr):
    """Emit 2026 HKUST scores and the selected contribution of each subject."""
    steps = prog.raw["hkust_formula_steps"]
    required = {CORE_SUBJECT_SLOT[step["subject"]]: step["weight"]
                for step in steps if step["type"] == "required"}
    bonus = next(c for c in prog.raw["calculation_constraints"] if c["type"] == "hkust_weighted_best")
    _, rate = get_bonus(prog)
    if len(required) != 2 or bonus["subject_count"] != 5:
        raise ValueError(f"{prog.code}: review changed 2026 HKUST score layout")

    columns = count(column_index_from_string("CY"))

    def put(expr):
        cell = f"{get_column_letter(next(columns))}{r}"
        ws[cell] = "=" + expr
        return cell

    # Attained CSD never fills a pool position or opens the bonus gate.
    base, ranks = {}, {}
    for s in SCORING_SLOTS:
        col = ENGINE_SLOTS[s][0]
        points = f"ROUND({col}${sr},6)"  # remove the template's tie offsets
        if s == "m1m2":
            points = f'IF(G{r}="v",{points},0)'
        elif s == "lang":
            points = f'IF(H{r}="E",{language_points(prog)},0)'
        base[s] = put(points)
        if s not in required:
            ranks[s] = put(_rank_expr(s, col))
    remaining = put("+".join(f"({base[s]}>0)" for s in ranks))
    entered = put(remaining + "".join(f"+({base[s]}>0)" for s in required))
    # Four programmes compare two complete alternatives. Compare scores
    # including the bonus, keeping the first recipe when the totals tie.
    options = next((step["options"] for step in steps if step["type"] == "better_of"),
                   [[step for step in steps if step["type"] == "best_from_pool"]])
    first, *other = [_ordered(put, base, ranks, entered, remaining, [_pool_rates(p) for p in pools], rate)
                     for pools in options]
    total, chosen = first
    if other:
        (second_total, second), = other
        prefer_second = put(f"{second_total}>{total}")
        chosen = {s: f"IF({prefer_second},{second[s]},{chosen[s]})" for s in ranks}
    for s in SCORING_SLOTS:
        col, value, _, mask, flag = ENGINE_SLOTS[s]
        if s in required:
            ws[f"{flag}{r}"] = True
            ws[f"{col}{r}"] = required[s]
        else:
            ws[f"{col}{r}"] = "=" + chosen[s]
        ws[f"{value}{r}"] = f"=ROUND({base[s]}*{col}{r},2)"
        ws[f"{mask}{r}"] = f"={value}{r}>0"
    ws[f"J{r}"] = f"=ROUND(SUMIF(AP{r}:AY{r},TRUE,V{r}:AE{r}),2)"
    return True
