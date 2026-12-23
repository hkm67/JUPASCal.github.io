import json
from pathlib import Path

from calculation_engine import calculate_programme_score


ROOT = Path(__file__).resolve().parents[2]
DATA_PATH = ROOT / "data" / "processed" / "JUPAS_2026_Unified_Data.json"

SUBJECTS = {
    "french": "French: Advanced Diploma of French Language Studies / Diploma of French Language Studies",
    "german": "German: Goethe-Certificate",
    "japanese": "Japanese: Japanese-Language Proficiency Test",
    "korean": "Korean: Test of Proficiency in Korean II",
    "spanish": "Spanish: Diploma of Spanish as a Foreign Language",
    "urdu": "Urdu: Urdu (International)",
}


def load_programmes():
    with DATA_PATH.open() as f:
        return {p["jupas_code"]: p for p in json.load(f)}


def cat_c_score(programmes, code, language, grade):
    programme = programmes[code]
    subject = SUBJECTS[language]
    result = calculate_programme_score({subject: grade}, programme)
    row = next(item for item in result["all_scores"] if item["subject"] == subject)
    return row["base_points"]


def main():
    programmes = load_programmes()

    checks = [
        ("JS1211", "japanese", "A", 7),
        ("JS1211", "japanese", "N3", 4),
        ("JS1211", "japanese", "D", 0),  # legacy broad value below listed CityU Japanese levels
        ("JS2020", "urdu", "E", 1),
        ("JS2020", "urdu", "B++", 5.5),
        ("JS3000", "japanese", "N1", 8.5),
        ("JS3337", "japanese", "N1", 8.5),
        ("JS3648", "japanese", "N1", 8.5),
        ("JS4006", "french", "A2", 3),
        ("JS4006", "japanese", "N1", 7),
        ("JS4501", "japanese", "N1", 6),
        ("JS4501", "japanese", "B", 5),
        ("JS4501", "japanese", "D", 0),
        ("JS4501", "korean", "Grade 5", 5),
        ("JS4502", "german", "C2", 6),
        ("JS4502", "spanish", "A2", 3),
        ("JS4502", "urdu", "B++", 5),
        ("JS4502", "urdu", "E", 3),
        ("JS5101", "french", "C1", 7),
        ("JS6004", "japanese", "N3", 4),
        ("JS7101", "japanese", "N2", 5),
        ("JS7101", "urdu", "C", 3),
        ("JS7101", "urdu", "D", 2),
        ("JS7101", "urdu", "E", 1),
        ("JS8001", "urdu", "E", 2),
        ("JS9009", "korean", "Grade 5", 6),
        ("JSSY01", "japanese", "N2", 2),
        ("JSSY01", "japanese", "N3", 0),
        ("JSSY01", "urdu", "C", 2),
        ("JSSY01", "urdu", "D", 0),
        ("JSSY01", "urdu", "E", 0),
        ("JSSV01", "urdu", "E", 2),
        ("JSSA01", "japanese", "N1", 0),
        ("JSSA02", "japanese", "N1", 7),
        ("JSSC02", "urdu", "A", 0),
        ("JSSH02", "urdu", "A", 0),
        ("JSST03", "japanese", "N1", 0),
        ("JSSW01", "urdu", "A", 0),
    ]

    for code, language, grade, expected in checks:
        actual = cat_c_score(programmes, code, language, grade)
        assert actual == expected, f"{code} {language} {grade}: expected {expected}, got {actual}"

    def score(code, grades, year="2025"):
        return calculate_programme_score(grades, programmes[code], year)["final_score"]

    japanese = SUBJECTS["japanese"]
    module = "Mathematics Extended Part (Module 1)"
    cores = ["Chinese Language", "English Language", "Mathematics (Compulsory Part)"]
    mixed = {**dict.fromkeys(cores, "4"), "Biology": "3", module: "5", japanese: "N1"}
    for year in ("2025", "2026"):
        for code in ("JS6004", "JS6418"):
            assert score(code, mixed, year) == 23.5
    mixed.update(dict.fromkeys(cores, "5"))
    assert score("JS6248", mixed) == 30.5
    assert score("JS6248", mixed, "2026") == 25
    assert score("JS3004", {**dict.fromkeys(cores, "5*"), "English Language": "5**", "Physics": "5**",
                            "Business, Accounting and Financial Studies": "5*", japanese: "N1"}) == 342.25
    print(f"Category C policy checks passed: {len(checks)} conversions and 7 mixed scores")


if __name__ == "__main__":
    main()
