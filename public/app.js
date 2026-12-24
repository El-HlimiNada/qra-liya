// The whole flow: camera, photo, checked explanation read aloud, then a conversation about the paper.
import { Live } from "/live.js";
import { Classic } from "/classic.js";

const $ = (id) => document.getElementById(id), one = (q) => document.querySelector(q), all = (q) => [...document.querySelectorAll(q)];
const video = $("video");
const STATES = { thinking: "صبر شوية…", speaking: "برك باش توقفني", listening: "هضر، راني كنسمعك", off: "برك وهضر معايا" };
let photo, paper, stream, sound, voice, run = 0;

const show = (name) => { document.body.dataset.screen = name; };
const icon = (id, name) => $(id).setAttribute("href", "#" + name);
const light = (card) => { all("article").forEach((a) => a.classList.toggle("on", a === card)); card?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };

// Sound is allowed only after a touch, so this is called from every button that starts something.
function wakeSound() { sound ??= new (window.AudioContext || window.webkitAudioContext)(); sound.resume(); }

function reset() { run++; voice?.close(); voice = null; light(null); }
function closeCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

async function openCamera() {
  reset(); wakeSound(); const mine = run;
  try {
    const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1920 } } });
    if (mine !== run) return camera.getTracks().forEach((t) => t.stop());
    stream = camera; video.srcObject = stream; await video.play(); show("camera");
  } catch { closeCamera(); $("file").value = ""; $("file").click(); }           // no camera access: use the phone's own camera
}

async function toJpeg(source, width, height) {
  const scale = Math.min(1, 1500 / Math.max(width, height)), canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
}

const events = (mine) => ({
  state(name) { if (mine !== run) return; $("orb").dataset.state = name; $("state").textContent = STATES[name]; },
  level(value) { if (mine === run) $("orb").style.setProperty("--level", value.toFixed(2)); },
  heard(text) { if (mine === run) bubble("me", text); },
  said(text) { if (mine === run) bubble("app", text); },
  tool(name, args) {
    if (mine !== run) return;
    if (name === "show_map" && args.place) setMap(args.place);
    const button = { show_map: $("map"), show_reminder: $("remind"), show_share: $("share") }[name];
    if (button && !button.hidden) { button.classList.remove("now"); void button.offsetWidth; button.classList.add("now"); }
  },
  lost() { if (mine === run) { voice = null; $("orb").dataset.state = "off"; $("state").textContent = STATES.off; } },
});

// The live conversation if it opens in time, else the slower way.
async function openVoice(mine) {
  const live = new Live(sound, events(mine));
  try { await live.open(); return live; } catch { live.close(); return new Classic(sound, events(mine)); }
}

async function explain(blob) {
  reset(); const mine = run; photo = blob;
  URL.revokeObjectURL($("paper").src); $("paper").src = $("waiting").src = URL.createObjectURL(blob); show("wait"); navigator.vibrate?.(40);
  const opening = openVoice(mine).then((v) => { if (mine !== run) v.close(); else voice = v; return v; });
  const hello = opening.then((v) => (v instanceof Live && mine === run ? v.say("واخا، كنشوف الورقة") : null));
  const form = new FormData(); form.append("photo", blob, "photo");
  let problem;
  try {
    const reply = await fetch("/api/read", { method: "POST", body: form, signal: AbortSignal.timeout(55000) });
    if (!reply.ok) throw new Error(reply.status);
    paper = await reply.json(); if (!paper.readable) problem = ["ما بانتش ليا مزيان", "قرب للضو، وعاود صور الورقة كاملة"];
  } catch { problem = ["ما قدرتش نقرا دابا", "شوف واش الأنترنيت خدام، وعاود من بعد شوية"]; }
  if (mine !== run) return;
  if (problem) { $("problem").textContent = problem[0]; $("advice").textContent = problem[1]; show("retry"); await hello; if (mine === run) { await voice.say(problem.join(". ")); voice?.close(); } return; }
  render(); show("result"); await hello; if (mine === run) readCards(true);
}

function render() {
  icon("kind", paper.kind); $("title").textContent = paper.title;
  one(".cards").hidden = false; one(".talk").hidden = true; one(".talk").replaceChildren();
  for (const card of all("[data-card]")) { const text = paper[card.dataset.card].trim(); card.hidden = !text; card.querySelector("p").textContent = text; }
  all("nav a").forEach((a) => a.classList.remove("now"));
  $("map").hidden = !paper.place; if (paper.place) setMap(paper.place);
  const summary = [paper.title, paper.what, paper.where, paper.todo].filter(Boolean).join("\n");
  $("share").href = "https://wa.me/?text=" + encodeURIComponent(summary + "\n\nقرا ليا: " + location.origin);
  $("remind").hidden = !paper.deadline;
  if (paper.deadline) {
    const day = paper.deadline.replaceAll("-", ""), next = new Date(paper.deadline + "T00:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
    $("remind").href = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(paper.title) + "&dates=" + day + "/" + next.toISOString().slice(0, 10).replaceAll("-", "") + "&details=" + encodeURIComponent(summary);
  }
}
function setMap(place) { $("map").hidden = false; $("map").href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(place); }

async function readCards(first) {
  const mine = run, talker = voice, cards = all("[data-card]").filter((c) => !c.hidden);
  one(".cards").hidden = false; one(".talk").hidden = true;
  const lines = [[null, paper.title], ...cards.map((c) => [c, c.querySelector("p").textContent])];
  talker.prepare?.(lines.map(([, text]) => text));
  if (first) await talker.tell(photo, "This is the paper. The app read it and checked it. Trust these facts: " + JSON.stringify(paper));
  for (const [card, text] of lines) {
    light(card);
    if (!(await talker.say(text)) || mine !== run) return light(null);
  }
  light(null);
  if (first && talker instanceof Live && !(await talker.say("إلا بغيتي تسولني على شي حاجة، هضر معايا"))) return;
  if (mine === run) talker.listen();
}

function bubble(who, text) {
  if (!/[\u0621-\u064a]/.test(text) || /[\u0400-\u04ff\u4e00-\u9fff]/.test(text)) return;      // a wrong transcription is not shown
  const talk = one(".talk"); one(".cards").hidden = true; talk.hidden = false;
  let last = talk.lastElementChild;
  if (!last || last.className !== who) { last = document.createElement("p"); last.className = who; talk.append(last); }
  last.textContent = text.trim(); last.scrollIntoView({ block: "end" });
}

$("open").onclick = $("again").onclick = $("retry").onclick = openCamera;
$("shoot").onclick = async () => { wakeSound(); const blob = await toJpeg(video, video.videoWidth, video.videoHeight); closeCamera(); explain(blob); };
$("file").onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try { const image = await createImageBitmap(file); explain(await toJpeg(image, image.width, image.height)); } catch { show("start"); }
};
all("[data-sample]").forEach((b) => { b.onclick = async () => { wakeSound(); explain(await (await fetch(`/samples/${b.dataset.sample}.jpg`)).blob()); }; });
$("orb").onclick = async () => {
  wakeSound(); if (voice) return voice.tap();
  const mine = run; $("orb").dataset.state = "thinking"; $("state").textContent = STATES.thinking;      // the conversation was closed: open a new one
  const talker = await openVoice(mine); if (mine !== run) return talker.close();
  voice = talker; await voice.tell(photo, "This is the paper. Trust these facts: " + JSON.stringify(paper));
  if (await voice.say("مرحبا، سولني")) voice.listen();
};
$("play").onclick = async () => {
  wakeSound(); const old = voice; if (old?.state === "speaking") return;
  if (!old || old.closed) { $("orb").onclick(); return; }
  readCards(false);
};
document.addEventListener("visibilitychange", () => { if (document.hidden) { voice?.close(); voice = null; events(run).state("off"); light(null); if (stream) { closeCamera(); show("start"); } } });
navigator.serviceWorker?.register("/sw.js");
