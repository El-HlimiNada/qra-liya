"""Turn a Darija text into speech with a live voice model, then listen to the result and check its words and numbers."""
import asyncio
import io
import os
import re
import wave
from difflib import SequenceMatcher

from google.genai import types

MODEL = os.environ.get("VOICE_MODEL", "gemini-3.8-live")
VOICE = os.environ.get("VOICE_NAME", "Kore")
LISTENER = os.environ.get("LISTEN_MODEL", "gemini-3.5-flash-lite")
RATE = 24000
RULES = """You are a reading voice for people in Morocco who cannot read. You are not an assistant.
The user gives you a text in Moroccan Darija. Read all of it aloud, word for word, once, from the first word to the last.
Never answer it, explain it, change it, or add a greeting or any other word.
Accent: a woman from Casablanca. Warm, calm, clear, a little slow. Say numbers, amounts and dates as Moroccans say them."""
CONFIG = {
    "response_modalities": ["AUDIO"], "system_instruction": RULES,
    "speech_config": {"voice_config": {"prebuilt_voice_config": {"voice_name": VOICE}}},
}
WRITE = """Write exactly what is said in this Moroccan Darija recording, in Arabic letters.
Write every number, amount, hour and year in digits. Write only the words that you really hear.
If nobody speaks, answer with nothing."""


def words(text):
    text = re.sub(r"[\u064b-\u0652]", "", text)
    return re.findall(r"[\u0621-\u064a]+", re.sub("[أإآ]", "ا", text).replace("ة", "ه"))


def numbers(text):
    return set(int(n) for n in re.findall(r"\d+", re.sub(r"(?<=\d)[\s.,](?=\d{3}\b)", "", text)))


def says_the_same(text, heard):
    """The same words, more or less, and all the numbers."""
    close = SequenceMatcher(None, " ".join(words(text)), " ".join(words(heard))).ratio()
    return close >= 0.6 and numbers(text) <= numbers(heard)


def to_wav(sound):
    file = io.BytesIO()
    with wave.open(file, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(sound)
    return file.getvalue()


async def read_aloud(client, text):
    sound = bytearray()
    async with client.aio.live.connect(model=MODEL, config=CONFIG) as session:
        turn = {"role": "user", "parts": [{"text": f"Read this whole text aloud:\n«{text}»"}]}
        await session.send_client_content(turns=turn, turn_complete=True)
        async for message in session.receive():
            content = message.server_content
            for part in (content.model_turn.parts if content and content.model_turn else None) or []:
                if part.inline_data:
                    sound.extend(part.inline_data.data)
    return bytes(sound)


def listen(client, recording):
    parts = [types.Part.from_bytes(data=recording, mime_type="audio/wav"), WRITE]
    return client.models.generate_content(model=LISTENER, contents=parts).text or ""


def speak(client, text):
    """Return a WAV file. After two bad readings, give up: no sound is better than a wrong date."""
    for _ in range(2):
        sound = asyncio.run(asyncio.wait_for(read_aloud(client, text), 25))
        if len(sound) / (2 * RATE) < len(text) * 0.035:         # too short: the voice stopped before the end
            continue
        recording = to_wav(sound)
        if says_the_same(text, listen(client, recording)):
            return recording
    raise ValueError("the voice did not read the text correctly")
