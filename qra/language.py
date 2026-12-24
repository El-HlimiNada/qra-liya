"""Small corrections that make the text easier to read aloud in Darija."""
import re

MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "ماي", "يونيو", "يوليوز", "غشت", "شتنبر", "أكتوبر", "نونبر", "دجنبر"]
SWAPS = [
    (r"(?<=\d),00(?!\d)", ""),                                   # 240,00 -> 240
    (r"(?<=\d)[ .\u00a0\u202f](?=\d{3}(?!\d))", ""),             # 2 500 -> 2500
    (r"\b(DHS?|MAD)\b", "درهم"),
    (r"(?<!\w)هذا(?!\w)", "هادا"), (r"(?<!\w)هذه(?!\w)", "هادي"),
    (r"(?<!\w)(مصحوبين|مصحوب|مصحوبة) ب", "وتجيب معاك "),
    (r"(?<!\w)على الساعة(?!\w)", "مع"), (r"(?<!\w)يوم(?!\w)", "نهار"), (r"(?<!\w)صباحا(?!\w)", "ديال الصباح"),
]
FORMAL = ["هذا", "هذه", "يجب", "سوف", "لكي", "الذي", "التي", "الآن", "الحضور", "مصحوبين", "يرجى", "المرجو"]


def date_in_words(found):
    day, month, year = found.groups()
    return f"{int(day)} {MONTHS[int(month) - 1]} {year}" if 1 <= int(month) <= 12 else found.group()


def tidy(text):
    text = re.sub(r"(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)", date_in_words, text)      # 22/01/2027 -> 22 يناير 2027
    for old, new in SWAPS:
        text = re.sub(old, new, text)
    return text.strip()


def without_latin(text):
    """Last step: names that are still in Latin letters are removed, because the voice reads them badly."""
    text = re.sub(r"(?:(?<!\w)(?:ديال|من عند|السيدة|السيد)\s+)?[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.-]*)*", "", text)
    return re.sub(r"\s+([،.])", r"\1", re.sub(r"\s{2,}", " ", text)).strip(" ،")


def problems(text):
    latin = [f"Latin letters: {word}" for word in re.findall(r"[A-Za-zÀ-ÿ]{2,}", text)]
    return latin + [f"formal Arabic: {word}" for word in FORMAL if re.search(rf"(?<!\w){word}(?!\w)", text)]
