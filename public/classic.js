// Backup when the live conversation is not possible: record a question, send it, play the answer.
async function post(url, body, ms = 58000) {
  const json = !(body instanceof FormData);
  const reply = await fetch(url, { method: "POST", body: json ? JSON.stringify(body) : body, headers: json ? { "Content-Type": "application/json" } : {}, signal: AbortSignal.timeout(ms) });
  if (!reply.ok) throw new Error(reply.status);
  return reply;
}
const asWav = (samples, rate) => {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2)), text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([view], { type: "audio/wav" });
};

export class Classic {
  constructor(sound, on) { this.sound = sound; this.on = on; this.ready = new Map(); }
  setState(state) { if (!this.closed) { this.state = state; this.on.state(state); } }
  async tell(photo) { this.photo = photo; }
  prepare(texts) { texts.forEach((text) => this.ready.set(text, this.get(text))); }
  get(text) { return post("/api/speak", { text }).then((r) => r.arrayBuffer()).then((b) => this.sound.decodeAudioData(b)).catch(() => null); }

  async say(text) {
    this.setState("thinking");
    const turn = this.turn = {}, buffer = await (this.ready.get(text) || this.get(text));
    if (this.closed || turn !== this.turn) return false;
    if (!buffer) return this.phoneVoice(text);
    this.setState("speaking");
    return new Promise((done) => {
      const piece = this.piece = this.sound.createBufferSource(); piece.buffer = buffer; piece.connect(this.sound.destination);
      this.stopPiece = () => { piece.onended = null; piece.stop(); done(false); };
      piece.onended = () => { this.stopPiece = null; done(true); }; piece.start();
    });
  }
  phoneVoice(text) {
    return new Promise((done) => {
      if (!window.speechSynthesis?.getVoices().some((v) => v.lang.startsWith("ar"))) return done(true);
      const words = new SpeechSynthesisUtterance(text); words.lang = "ar-MA"; words.rate = 0.9; words.onend = words.onerror = () => done(true);
      this.setState("speaking"); speechSynthesis.speak(words);
    });
  }
  async listen() { this.setState("off"); }                                       // here the person must press to speak
  async tap() {
    if (this.recorder?.state === "recording") return this.recorder.stop();
    this.turn = {}; this.stopPiece?.(); this.stopPiece = null; window.speechSynthesis?.cancel();
    let mic; try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return this.setState("off"); }
    const pieces = [], recorder = this.recorder = new MediaRecorder(mic);
    recorder.ondataavailable = (e) => pieces.push(e.data);
    recorder.onstop = async () => {
      mic.getTracks().forEach((t) => t.stop()); if (this.closed) return;
      this.setState("thinking"); let answer = "ما سمعتكش مزيان، عاود سول";
      try {
        const heard = await this.sound.decodeAudioData(await new Blob(pieces).arrayBuffer()), form = new FormData();
        const small = new OfflineAudioContext(1, Math.ceil(heard.duration * 16000), 16000), source = small.createBufferSource(); source.buffer = heard; source.connect(small.destination); source.start();
        form.append("photo", this.photo, "photo"); form.append("recording", asWav((await small.startRendering()).getChannelData(0), 16000), "recording");
        const reply = await (await post("/api/ask", form)).json(); if (reply.question) this.on.heard(reply.question); answer = reply.answer || answer;
      } catch { /* the answer above is said */ }
      this.on.said(answer); await this.say(answer); this.setState("off");
    };
    recorder.start(); this.setState("listening"); setTimeout(() => recorder.state === "recording" && recorder.stop(), 15000);
  }
  close() { if (this.closed) return; if (this.recorder?.state === "recording") this.recorder.stop(); this.closed = true; this.turn = {}; this.stopPiece?.(); window.speechSynthesis?.cancel(); }
}
