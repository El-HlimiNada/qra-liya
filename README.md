# Qra Liya (قرا ليا)

**Try it: https://qra-liya.vercel.app**

Take a photo of any paper and hear, in simple Moroccan Darija, **what it says, where to go and what to do**. Then ask a question about it by voice. Made for people who cannot read.

![Qra Liya](public/og.png)

## How it works

1. The phone takes the photo and makes it smaller (`public/`, plain HTML, CSS and JavaScript, can be installed on the phone).
2. A small FastAPI service (`api/index.py`) sends it to a Gemini model, which must answer in a fixed JSON format (`qra/reader.py`). The language is then corrected (`qra/language.py`).
3. **Live conversation** (`qra/talk.py`, `public/live.js`): the service gives the phone a pass for one conversation of 10 minutes at most, with the rules already fixed. The phone then talks to the voice model directly, over a WebSocket, so the voice starts in about half a second. The API key never leaves the server.
4. The checked cards are read one by one. A sentence that was cut, or that holds a number that is not in the text, is read again.
5. During the conversation the model can call three tools: show the nearest places on a map, put the date in the calendar, or send the explanation with WhatsApp.
6. If the live connection is not possible, a slower way is used (`public/classic.js`, `qra/voice.py`), where every recording is written down again and checked.

If the paper is not clear, the app asks for a new photo instead of guessing.

## Safety rules

- Only what is written on the paper is said. If the answer is not there, the app says so.
- Medicines: the app never says a name or a dose, it sends the person to a pharmacist.
- Free answers in the conversation come from the model and are not checked word by word: the checked text stays on the cards.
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
| the same with a small word list, on 11 papers (3 more: the samples of the app) | 11 / 11 | 11 / 11 |

The instructions were improved on these same papers, so new papers are needed for a fair measure.

The bigger free models (gemini-3.6-flash, gemini-3.8-flash) wrote nicer Darija but often took more than 20 seconds or answered "high demand", so the app uses the small one and corrects its language (`qra/language.py`), first by rule, then with one rewrite that must keep the same numbers.
