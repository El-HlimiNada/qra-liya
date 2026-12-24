# Qra Liya (قرا ليا)

**Try it: https://qra-liya.vercel.app**

Take a photo of any paper and hear, in simple Moroccan Darija, **what it says, where to go and what to do**. Then ask a question about it by voice. Made for people who cannot read.

## How it works

1. The phone takes the photo and makes it smaller (`public/`, plain HTML, CSS and JavaScript, can be installed on the phone).
2. A small FastAPI service (`api/index.py`) checks the file and sends it to a Gemini model, which must answer in a fixed JSON format (`qra/reader.py`).
3. The answer is shown as three cards and read aloud (`qra/voice.py`). Every recording is written down again by a second model: if a number is missing or the words are different, it is refused. If the paper is not clear, the app asks for a new photo instead of guessing.

## Safety rules

- Only what is written on the paper is said. If the answer is not there, the app says so.
- Medicines: the app never says a name or a dose, it sends the person to a pharmacist.
- The service saves no photo, question or answer.
- **Test version:** it uses the free Gemini tier, where Google may use the content to improve its products. Do not send papers with personal information.

## Run it

```
pip install -r requirements-dev.txt
export GEMINI_API_KEY=...
uvicorn api.index:app --reload
```

Tests: `pytest`. With Docker: `docker build -t qra-liya .` then `docker run -p 8000:8000 -e GEMINI_API_KEY=... qra-liya`.

## Evaluation

`python eval/run.py` makes 8 invented papers (bill, bank card, blood test, school, town hall, contract, prescription and one blurred paper), reads them with the real model and checks the facts automatically. It is a first check on clean invented papers, not a measure on real ones.

| Reading, 24 December 2026 | facts correct | also pure Darija |
|---|---|---|
| gemini-3.5-flash-lite, first instructions | 8 / 8 | not checked (some answers were in Latin letters) |
| gemini-3.5-flash-lite, stricter instructions | 8 / 8 | 6 / 8 |
| gemini-3.5-flash-lite, examples and automatic correction | 8 / 8 | 8 / 8 |

The instructions were improved on these same 8 papers, so new papers are needed for a fair measure.

The bigger free models (gemini-3.6-flash, gemini-3.8-flash) wrote nicer Darija but often took more than 20 seconds or answered "high demand", so the app uses the small one and corrects its language (`qra/language.py`), first by rule, then with one rewrite that must keep the same numbers.
