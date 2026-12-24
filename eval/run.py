"""Read every test paper with the real model and count the correct answers. Needs GEMINI_API_KEY."""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import papers  # noqa: E402
from check import check  # noqa: E402
from qra.reader import MODEL, make_client, read_paper  # noqa: E402

papers.make_all("papers")
client, good, rows = make_client(), 0, []
for name, _, _, facts, forbidden in papers.PAPERS:
    answer = None
    for attempt in range(4):
        try:
            answer = read_paper(client, Path("papers", f"{name}.jpg").read_bytes())
            break
        except Exception as error:
            print("retry", type(error).__name__, str(error)[:150])
            time.sleep(20)
    problems = check(name, answer, facts, forbidden) if answer else ["no answer"]
    good += not problems
    rows.append({"paper": name, "ok": not problems, "problems": problems, "answer": answer})
    print("OK " if not problems else "BAD", name, problems, json.dumps(answer, ensure_ascii=False))
    time.sleep(5)
print(f"{MODEL}: {good} / {len(rows)} papers correct")
Path("results.json").write_text(json.dumps({"model": MODEL, "good": good, "papers": rows}, ensure_ascii=False, indent=1), encoding="utf-8")
