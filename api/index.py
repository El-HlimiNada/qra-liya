"""The web service: read a paper, answer a question about it, and speak. Nothing is saved."""
import sys
import time
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from qra import reader, talk, voice  # noqa: E402

MAX_BYTES = 2_000_000
PER_MINUTE = 40
app = FastAPI(title="Qra Liya")
calls = defaultdict(deque)


@lru_cache
def client():
    return reader.make_client()


@lru_cache
def talk_client():
    return talk.make_client()


def limit(request: Request):
    """A simple limit for each visitor, so that one person cannot use all the free quota."""
    visitor = request.headers.get("x-forwarded-for", request.client.host if request.client else "?").split(",")[0]
    now, times = time.time(), calls[visitor]
    while times and times[0] < now - 60:
        times.popleft()
    if len(times) >= PER_MINUTE:
        raise HTTPException(429, "Too many requests, wait a minute")
    times.append(now)


async def content(file: UploadFile, start: bytes):
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File too big")
    if not data.startswith(start):
        raise HTTPException(415, "Wrong kind of file")
    return data


def run(job, *args, using=None):
    try:
        return job((using or client)(), *args)
    except Exception as error:
        print("AI service error:", type(error).__name__)      # never print the paper or the answer
        raise HTTPException(502, "The AI service did not answer")


@app.post("/api/read", dependencies=[Depends(limit)])
async def read(photo: UploadFile):
    return run(reader.read_paper, await content(photo, b"\xff\xd8"))


@app.post("/api/ask", dependencies=[Depends(limit)])
async def ask(photo: UploadFile, recording: UploadFile):
    return run(reader.answer_question, await content(photo, b"\xff\xd8"), await content(recording, b"RIFF"))


class Words(BaseModel):
    text: str = Field(min_length=1, max_length=700)


@app.post("/api/speak", dependencies=[Depends(limit)])
def say(words: Words):
    return Response(run(voice.speak, words.text), media_type="audio/wav", headers={"Cache-Control": "no-store"})


@app.post("/api/talk", dependencies=[Depends(limit)])
def start_talk():
    return run(talk.make_pass, using=talk_client)


@app.get("/api/health")
def health():
    return {"ok": True}


if (ROOT / "public").is_dir():                                # on Vercel the files are served without Python
    app.mount("/", StaticFiles(directory=ROOT / "public", html=True))
