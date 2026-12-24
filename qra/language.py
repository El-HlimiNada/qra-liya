"""Small corrections that make the text easier to read aloud in Darija."""
import re

SWAPS = [
    (r"(?<=\d),00(?!\d)", ""),                                   # 240,00 -> 240
    (r"(?<=\d)[ .\u00a0\u202f](?=\d{3}(?!\d))", ""),             # 2 500 -> 2500
    (r"\b(DHS?|MAD)\b", "درهم"),
    (r"(?<!\w)هذا(?!\w)", "هادا"), (r"(?<!\w)هذه(?!\w)", "هادي"),
    (r"(?<!\w)(مصحوبين|مصحوب|مصحوبة) ب", "وتجيب معاك "),
    (r"(?<!\w)على الساعة(?!\w)", "مع"), (r"(?<!\w)يوم(?!\w)", "نهار"), (r"(?<!\w)صباحا(?!\w)", "ديال الصباح"),
]
FORMAL = ["هذا", "هذه", "يجب", "سوف", "لكي", "الذي", "التي", "الآن", "الحضور", "مصحوبين", "يرجى", "المرجو"]


def tidy(text):
    for old, new in SWAPS:
        text = re.sub(old, new, text)
    return text.strip()


def problems(text):
    latin = [f"Latin letters: {word}" for word in re.findall(r"[A-Za-zÀ-ÿ]{2,}", text)]
    return latin + [f"formal Arabic: {word}" for word in FORMAL if re.search(rf"(?<!\w){word}(?!\w)", text)]
