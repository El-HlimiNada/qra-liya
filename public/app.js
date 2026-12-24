// The whole flow: camera, photo, explanation read aloud, question by voice.
const $ = (id) => document.getElementById(id);
const video = $("video"), player = new Audio();
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
let photo, stream, recorder, run = 0, turn = 0, parts = [], sounds = [];

const show = (name) => { document.body.dataset.screen = name; };
const icon = (id, name) => $(id).setAttribute("href", "#" + name);

function closeCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }

async function openCamera() {
  run++; quiet(); player.src = SILENCE; player.play().catch(() => {});       // phones allow sound only after a touch
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1920 } } });
    video.srcObject = stream; await video.play(); show("camera");
  } catch { closeCamera(); $("file").value = ""; $("file").click(); }           // no camera access: use the phone's own camera
}

async function toJpeg(source, width, height) {
  const scale = Math.min(1, 1800 / Math.max(width, height)), canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
}

async function post(url, fields, ms = 55000) {
  const json = fields.text !== undefined, body = json ? JSON.stringify(fields) : new FormData();
  if (!json) for (const [name, blob] of Object.entries(fields)) body.append(name, blob, name);
  const reply = await fetch(url, { method: "POST", body, headers: json ? { "Content-Type": "application/json" } : {}, signal: AbortSignal.timeout(ms) });
  if (!reply.ok) throw new Error(reply.status);
  return reply;
}

function trouble(title, advice) {
  $("problem").textContent = title; $("advice").textContent = advice; show("retry"); say([[null, title], [null, advice]]);
}

async function explain(blob) {
  const mine = ++run; photo = blob;
  URL.revokeObjectURL($("paper").src); $("paper").src = $("waiting").src = URL.createObjectURL(blob);
  show("wait");
  let paper;
  try { paper = await (await post("/api/read", { photo: blob })).json(); }
  catch { if (mine === run) trouble("ما قدرتش نقرا دابا", "شوف واش الأنترنيت خدام، وعاود من بعد شوية"); return; }
  if (mine !== run) return;
  if (!paper.readable) return trouble("ما بانتش ليا مزيان", "قرب للضو، وعاود صور الورقة كاملة");
  icon("kind", paper.kind); $("title").textContent = paper.title;
  document.querySelector(".cards").hidden = false; document.querySelector(".talk").hidden = true;
  const spoken = [[null, paper.title]];
  for (const card of document.querySelectorAll("[data-card]")) {
    const text = paper[card.dataset.card].trim();
    card.hidden = !text; card.querySelector("p").textContent = text;
    if (text) spoken.push([card, text]);
  }
  show("result"); say(spoken);
}

// ---- voice: every card is one piece of sound; the pieces are asked for together and played one after the other
function light(card) { document.querySelectorAll("article").forEach((a) => a.classList.toggle("on", a === card)); card?.scrollIntoView({ block: "nearest" }); }
function quiet() { turn++; player.pause(); window.speechSynthesis?.cancel(); light(null); icon("playicon", "speaker"); }

const getSound = (text) => post("/api/speak", { text }, 58000).then((r) => r.blob()).then((b) => URL.createObjectURL(b), () => "");

async function say(list) {
  quiet(); parts = list; sounds.forEach(async (s) => { const url = await s; if (url) URL.revokeObjectURL(url); });
  sounds = list.map(([, text]) => getSound(text));
  $("play").disabled = true;
  await playAll();
}
async function playAll() {
  const mine = ++turn, list = parts;
  for (const [i, [card, text]] of list.entries()) {
    const url = await sounds[i];
    if (mine !== turn) return;
    $("play").disabled = false; light(card);
    if (!(url && await playSound(url)) && mine === turn) await phoneVoice(text);
    if (mine !== turn) return;
  }
  light(null); icon("playicon", "speaker"); turn++;
}
function playSound(url) {
  return new Promise((done) => {
    player.onended = () => done(true); player.onerror = () => done(false);
    player.src = url; player.play().catch((e) => { if (e.name !== "AbortError") done(false); });
  });
}
function phoneVoice(text) {                                                       // backup: the voice of the phone
  return new Promise((done) => {
    if (!window.speechSynthesis?.getVoices().some((v) => v.lang.startsWith("ar"))) return done();
    const words = new SpeechSynthesisUtterance(text); words.lang = "ar-MA"; words.rate = 0.9;
    words.onstart = () => icon("playicon", "pause"); words.onend = words.onerror = done;
    speechSynthesis.speak(words);
  });
}
player.onplay = () => { if (player.src !== SILENCE) icon("playicon", "pause"); };
player.onpause = () => icon("playicon", "speaker");
$("play").onclick = () => {
  if (window.speechSynthesis?.speaking) return quiet();
  if (!player.paused) return player.pause();
  if (player.src !== SILENCE && player.currentTime > 0 && !player.ended) return player.play();
  if (parts.length) playAll();
};

// ---- question by voice
function wav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2)), text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([view], { type: "audio/wav" });
}
async function toWav(blob) {
  const context = new AudioContext(), sound = await context.decodeAudioData(await blob.arrayBuffer()); context.close();
  const offline = new OfflineAudioContext(1, Math.ceil(sound.duration * 16000), 16000), source = offline.createBufferSource();
  source.buffer = sound; source.connect(offline.destination); source.start();
  return wav((await offline.startRendering()).getChannelData(0), 16000);
}
function talk(question, answer) {
  document.querySelector(".cards").hidden = true; document.querySelector(".talk").hidden = false;
  $("question").hidden = !question; $("question").textContent = question; $("answer").textContent = answer;
}
$("ask").onclick = async () => {
  if (recorder?.state === "recording") return recorder.stop();
  quiet(); parts = []; const mine = run;
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { const text = "خاصك تسمح للميكرو باش تقدر تسول"; talk("", text); return say([[null, text]]); }
  const pieces = []; recorder = new MediaRecorder(mic);
  recorder.ondataavailable = (e) => pieces.push(e.data);
  recorder.onstop = async () => {
    mic.getTracks().forEach((t) => t.stop()); $("ask").classList.remove("on"); icon("askicon", "mic");
    if (mine !== run) return;
    $("ask").disabled = true; talk("", "صبر شوية…");
    let text = "ما سمعتكش مزيان، عاود سول", question = "";
    try { const reply = await (await post("/api/ask", { photo, recording: await toWav(new Blob(pieces)) })).json(); question = reply.question; text = reply.answer || text; } catch {}
    $("ask").disabled = false;
    if (mine !== run) return;
    talk(question, text); say([[null, text]]);
  };
  recorder.start(); $("ask").classList.add("on"); icon("askicon", "stop");
  const current = recorder; setTimeout(() => current.state === "recording" && current.stop(), 15000);
};

$("open").onclick = $("again").onclick = $("retry").onclick = openCamera;
$("shoot").onclick = async () => { const blob = await toJpeg(video, video.videoWidth, video.videoHeight); closeCamera(); explain(blob); };
$("file").onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try { const image = await createImageBitmap(file); explain(await toJpeg(image, image.width, image.height)); }
  catch { trouble("ما بانتش ليا مزيان", "عاود صور الورقة"); }
};
document.addEventListener("visibilitychange", () => { if (document.hidden) { quiet(); if (stream) { closeCamera(); show("start"); } } });
navigator.serviceWorker?.register("/sw.js");
