"""Compare an answer with the facts that are really on the paper."""
import re

from qra.language import problems as language_problems


def digits(text):
    return re.sub(r"(?<=\d)[\s.\u00a0\u202f](?=\d{3}\b)", "", text)      # 2 500 and 2.500 -> 2500


def check(name, answer, facts, forbidden):
    if name == "unreadable":
        return ["read a paper that nobody can read"] if answer["readable"] else []
    problems = [] if answer["readable"] else ["said unreadable"]
    text = " ".join([answer["title"], answer["what"], answer["where"], answer["todo"]])
    said = digits(text)
    problems += language_problems(text)
    problems += [f"missing {fact}" for fact in facts if not re.search(rf"(?<!\d){fact}(?!\d)", said)]
    problems += [f"said {word}" for word in forbidden if re.search(rf"(?<!\d){word}(?!\d)", said)]
    return problems
