"""CUHK and HKU conversions used in the 2026 and 2027 admission guides."""
import json
from pathlib import Path

_REGISTRY = Path(__file__).resolve().parents[2] / "data/raw/subjects.canonical.json"
SUBJECTS = json.loads(_REGISTRY.read_text(encoding="utf-8"))
SCALE = {"5**": 8.5, "5*": 7, "5": 5.5, "4": 4, "3": 3, "2": 2, "1": 1, "A": 0, "attained": 0}


def conversion_table(school, *, medicine=False):
    # CUHK handbook pp. 1 and 10, and HKU's JUPAS "Conversion of Levels" table.
    category_a = SCALE.copy()
    if school == "CUHK":
        if medicine:
            category_a.update({"5**": 7, "5*": 6, "5": 5})
        top, second = category_a["5*"], category_a["5"]
        european = {"C2": top, "C1": second, "B2": 4, "B1": 3, "A2": 3}
        japanese = {"N1": top, "N2": second, "N3": 4}
        korean = {"Grade 6": top, "Grade 5": second, "Grade 4": 4, "Grade 3": 3}
        urdu = {"A++": top, "A+": top, "A": top, "B++": second, "B+": second, "B": second,
                "C": 4, "D": 3, "E": 3}
    elif school == "HKU" and not medicine:
        european = {"C2": 8.5, "C1": 8.5, "B2": 7, "B1": 5.5, "A2": 4}
        japanese = {"N1": 8.5, "N2": 7, "N3": 4}
        korean = {"Grade 6": 8.5, "Grade 5": 7, "Grade 4": 5.5, "Grade 3": 4}
        urdu = {"A++": 8.5, "A+": 8.5, "A": 8.5, "B++": 7, "B+": 5.5, "B": 4,
                "C": 3, "D": 2, "E": 1}
    else:
        raise ValueError(f"Review the score conversion table for {school}")
    levels = {"French": european, "German": european, "Spanish": european,
              "Japanese": japanese, "Korean": korean, "Urdu": urdu}
    by_language = {name: levels[name.split(":")[0]].copy() for name in SUBJECTS["category_c"]}
    return dict(category_a=category_a, category_c_by_language=by_language)
