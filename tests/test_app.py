import io
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from google.genai import errors
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "eval")]
from api import index  # noqa: E402
from check import check  # noqa: E402
from qra import reader, voice  # noqa: E402
from qra.language import tidy, without_latin  # noqa: E402

PAPER = {"readable": True, "kind": "bill", "title": "فاتورة", "what": "خاصك 240 درهم", "where": "", "todo": "", "place": "", "deadline": "", "amounts": [], "dates": []}


def photo(kind="JPEG"):
    file = io.BytesIO()
    Image.new("RGB", (40, 60), "white").save(file, kind)
    return file.getvalue()


@pytest.fixture
def app(monkeypatch):
    index.calls.clear()
    monkeypatch.setattr(index, "client", lambda: None)
    monkeypatch.setattr(index.reader, "read_paper", lambda client, image: PAPER)
    monkeypatch.setattr(index.reader, "answer_question", lambda client, image, sound: {"question": "س", "answer": "ج"})
    monkeypatch.setattr(index.voice, "speak", lambda client, text: b"RIFFsound")
    return TestClient(index.app)


def test_read(app):
    assert app.post("/api/read", files={"photo": photo()}).json() == PAPER


def test_ask_and_speak(app):
    assert app.post("/api/ask", files={"photo": photo(), "recording": b"RIFF...."}).json()["answer"] == "ج"
    assert app.post("/api/speak", json={"text": "سلام"}).content == b"RIFFsound"


def test_refuses_bad_files(app):
    assert app.post("/api/read", files={"photo": photo("PNG")}).status_code == 415
    assert app.post("/api/read", files={"photo": b"\xff\xd8" + b"0" * 2_000_001}).status_code == 413
    assert app.post("/api/speak", json={"text": "a" * 701}).status_code == 422


def test_limit(app):
    codes = [app.post("/api/speak", json={"text": "a"}).status_code for _ in range(index.PER_MINUTE + 1)]
    assert codes[-2:] == [200, 429]


def test_errors_stay_private(app, monkeypatch, capsys):
    def fail(client, image):
        raise ValueError("secret paper")
    monkeypatch.setattr(index.reader, "read_paper", fail)
    reply = app.post("/api/read", files={"photo": photo()})
    assert reply.status_code == 502 and "secret" not in reply.text + capsys.readouterr().out


def test_empty_answer_means_unreadable(monkeypatch):
    monkeypatch.setattr(reader, "ask_model", lambda *a: {**PAPER, "what": " "})
    assert reader.read_paper(None, b"")["readable"] is False


def test_check_finds_mistakes():
    assert check("x", {**PAPER, "what": "2 500 درهم و 5.000"}, ["2500", "5000"], []) == []
    assert check("x", {**PAPER, "what": "3 مرات"}, ["240"], ["3"]) == ["missing 240", "said 3"]
    assert check("x", {**PAPER, "what": "هذه facture"}, [], []) == ["Latin letters: facture", "formal Arabic: هذه"]


def test_corrections_by_rule():
    assert tidy("هذا عقد، الكرا 2 500,00 DH، يوم 11 يناير 2027") == "هادا عقد، الكرا 2500 درهم، نهار 11 يناير 2027"
    assert tidy("خاصك تخلص قبل 22/01/2027") == "خاصك تخلص قبل 22 يناير 2027"
    assert tidy("99/99/2027") == "99/99/2027"
    assert tidy("مصحوبين بالبطاقة") == "وتجيب معاك البطاقة"


def test_new_version_must_keep_the_numbers(monkeypatch):
    paper = {**PAPER, "what": "facture ديال 240 درهم"}
    for text, kept in [("فاتورة ديال 240 درهم", True), ("فاتورة ديال 24 درهم", False)]:
        monkeypatch.setattr(reader, "ask_model", lambda *a, text=text: {**PAPER, "what": text})
        assert (reader.in_darija(None, paper)["what"] == text) is kept


def test_second_model_when_the_first_is_busy():
    class Models:
        used = []

        def generate_content(self, model, contents, config):
            self.used.append(model)
            if model == reader.MODEL:
                raise errors.ServerError(503, {"error": {"message": "busy"}})
            return SimpleNamespace(text='{"answer": "ok"}')
    client = SimpleNamespace(models=Models())
    assert reader.ask_model(client, [], {}) == {"answer": "ok"}
    assert Models.used == [reader.MODEL, reader.BACKUP]


def test_voice_is_checked(monkeypatch):
    text = "خاصك تخلص قبل 15 يناير 2027"
    good, short = b"\0" * voice.RATE * 2 * 3, b"\0" * voice.RATE
    heard = iter(["خاصك تخلص قبل 16 يناير 2027", "خاصك تخلص قبل 15 يناير 2027"])
    sounds = iter([good, good])

    async def fake(client, words):
        return next(sounds)
    monkeypatch.setattr(voice, "read_aloud", fake)
    monkeypatch.setattr(voice, "listen", lambda client, recording: next(heard))
    assert voice.speak(None, text).startswith(b"RIFF")          # the wrong date is refused, the second try is right
    sounds = iter([short, short])
    with pytest.raises(ValueError):
        voice.speak(None, text)


def test_question_is_heard_before_the_paper_is_read(monkeypatch):
    seen = []
    monkeypatch.setattr(reader, "listen", lambda client, sound: "فين نخلص؟")
    monkeypatch.setattr(reader, "ask_model", lambda client, parts, schema: seen.append(parts[-1]) or {"answer": "هادشي ما مكتوبش ف الورقة"})
    assert reader.answer_question(None, b"", b"RIFF")["question"] == "فين نخلص؟"
    assert seen[0].endswith("فين نخلص؟")
    monkeypatch.setattr(reader, "listen", lambda client, sound: " ")
    assert reader.answer_question(None, b"", b"RIFF")["question"] == "" and len(seen) == 1


def test_date_must_be_on_the_paper():
    paper = {**PAPER, "dates": ["10/02/2027"]}
    assert reader.real_deadline({**paper, "deadline": "2027-02-10"}) == "2027-02-10"
    assert reader.real_deadline({**paper, "deadline": "2027-02-28"}) == ""
    assert reader.real_deadline({**paper, "deadline": "soon"}) == ""


def test_latin_names_are_removed():
    assert without_latin("هادي فاتورة ديال الما ديال Mme Amina EXEMPLE، فيها 150 درهم") == "هادي فاتورة ديال الما، فيها 150 درهم"
    assert without_latin("جميع وكالات société Exemple Eau") == "جميع وكالات"


def test_talk_pass(app, monkeypatch):
    asked = {}
    fake = SimpleNamespace(auth_tokens=SimpleNamespace(create=lambda config: asked.update(config) or SimpleNamespace(name="t1")))
    monkeypatch.setattr(index, "talk_client", lambda: fake)
    reply = app.post("/api/talk").json()
    assert reply["url"].endswith("access_token=t1") and asked["uses"] == 1
    assert "never say a name, a dose" in asked["live_connect_constraints"]["config"]["system_instruction"]
