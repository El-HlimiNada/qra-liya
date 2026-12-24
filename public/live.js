// A live conversation: the phone sends the voice to the model and plays the answer while it is still being spoken.
const toBase64 = (buffer) => { const bytes = new Uint8Array(buffer); let text = ""; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text); };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export class Live {
  // on: state(name), level(0 to 1), heard(text), said(text), tool(name, args), lost()
  constructor(sound, on) { this.sound = sound; this.on = on; this.playing = new Set(); this.playUntil = 0; this.state = ""; this.context = []; this.said = this.heard = ""; }

  setState(state) { if (this.state !== state && !this.closed) { this.state = state; this.on.state(state); } }

  async open() {
    const reply = await fetch("/api/talk", { method: "POST", signal: AbortSignal.timeout(8000) });
    if (!reply.ok) throw new Error(reply.status);
    const { url, model } = await reply.json();
    if (this.closed) throw new Error("closed");
    this.out = this.sound.createAnalyser(); this.out.fftSize = 256; this.out.connect(this.sound.destination);
    this.socket = new WebSocket(url); this.socket.binaryType = "arraybuffer";
    await new Promise((ready, fail) => {
      this.ready = ready; setTimeout(fail, 8000, new Error("slow"));
      this.socket.onopen = () => this.send({ setup: { model } });
      this.socket.onclose = () => { fail(new Error("closed")); this.lost(); };
      this.socket.onmessage = ({ data }) => this.receive(JSON.parse(typeof data === "string" ? data : new TextDecoder().decode(data)));
    });
    this.showLevel();
  }

  send(message) { if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message)); }

  async tell(photo, words) { this.context = [{ inlineData: { mimeType: "image/jpeg", data: toBase64(await photo.arrayBuffer()) } }, { text: words }]; }

  // Read a text aloud. Gives true if it was read to the end, false if the person stopped it.
  async say(text) {
    for (let attempt = 0; attempt < 2; attempt++) {
      this.setState("thinking"); this.seconds = 0; this.said = ""; this.skip = false;
      this.send({ clientContent: { turns: [{ role: "user", parts: [...this.context, { text: `««${text}»»` }] }], turnComplete: true } }); this.context = [];
      const finished = await Promise.race([new Promise((done) => { this.finish = done; }), sleep(30000).then(() => false)]);
      this.finish = null;
      if (!finished || this.closed) return false;
      const extra = (this.said.match(/\d+/g) || []).some((n) => !text.includes(n)) || /say/i.test(this.said);   // something that is not in the text
      if (this.seconds >= text.length * 0.035 && !extra) return true;                          // else it was cut: read it again
    }
    return true;
  }

  receive(message) {
    if (message.setupComplete) this.ready();
    if (message.toolCall) {
      const calls = message.toolCall.functionCalls; calls.forEach((c) => this.on.tool(c.name, c.args || {}));
      this.send({ toolResponse: { functionResponses: calls.map((c) => ({ id: c.id, name: c.name, response: { result: "the button is on the screen" } })) } });
    }
    const content = message.serverContent; if (!content) return;
    if (content.interrupted) { this.stopSound(); this.skip = false; }
    if (content.inputTranscription?.text) { this.heard += content.inputTranscription.text; this.on.heard(this.heard); }
    for (const part of content.modelTurn?.parts || []) if (part.inlineData && !this.skip) this.play(part.inlineData.data);
    if (content.outputTranscription?.text && !this.skip) { this.said += content.outputTranscription.text; if (!this.finish) this.on.said(this.said); }
    if (content.turnComplete) { this.skip = false; this.turnOver = true; if (!this.playing.size) this.turnEnd(); }
  }

  play(base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), samples = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    const buffer = this.sound.createBuffer(1, samples.length, 24000), data = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) data[i] = samples[i] / 32768;
    const piece = this.sound.createBufferSource(); piece.buffer = buffer; piece.connect(this.out);
    this.playUntil = Math.max(this.playUntil, this.sound.currentTime + 0.08); piece.start(this.playUntil); this.playUntil += buffer.duration;
    this.seconds = (this.seconds || 0) + buffer.duration; this.turnOver = false; this.playing.add(piece); this.setState("speaking");
    piece.onended = () => { this.playing.delete(piece); if (!this.playing.size && this.turnOver) this.turnEnd(); };
  }

  stopSound() { for (const piece of this.playing) { piece.onended = null; piece.stop(); } this.playing.clear(); this.playUntil = 0; }

  turnEnd() {
    this.turnOver = false;
    if (this.finish) this.finish(true); else if (this.state !== "off") this.listen();
  }

  async listen() {
    this.heard = this.said = "";
    if (!this.mic) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (this.closed) return mic.getTracks().forEach((t) => t.stop());
        this.mic = mic; await this.sound.audioWorklet.addModule("/mic.js");
        const worker = new AudioWorkletNode(this.sound, "mic"), silent = this.sound.createGain(); silent.gain.value = 0;
        this.sound.createMediaStreamSource(mic).connect(worker).connect(silent).connect(this.sound.destination);
        worker.port.onmessage = ({ data }) => {                                     // the microphone is heard only while the app is silent
          if (this.state !== "listening") return;
          this.micLevel = data.peak; this.send({ realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: toBase64(data.sound) } } });
        };
      } catch { return this.setState("off"); }
    }
    this.setState("listening");
  }

  // One button: stop the voice and listen, or close and open the microphone.
  tap() {
    if (this.state === "speaking" || this.state === "thinking") {
      this.skip = !this.turnOver; this.stopSound(); const finish = this.finish; this.finish = null; finish?.(false); this.listen();
    } else if (this.state === "listening") { this.send({ realtimeInput: { audioStreamEnd: true } }); this.setState("off"); } else this.listen();
  }

  showLevel() {
    if (this.closed) return;
    const wave = new Uint8Array(this.out.frequencyBinCount); let level = 0;
    if (this.state === "speaking") { this.out.getByteTimeDomainData(wave); level = Math.min(1, Math.max(...wave.map((v) => Math.abs(v - 128))) / 70); }
    if (this.state === "listening") { level = Math.min(1, (this.micLevel || 0) * 3); this.micLevel = (this.micLevel || 0) * 0.9; }
    this.on.level(level); requestAnimationFrame(() => this.showLevel());
  }

  lost() { if (this.closed) return; this.close(); this.on.lost(); }
  close() {
    if (this.closed) return;
    this.closed = true; this.stopSound(); this.mic?.getTracks().forEach((t) => t.stop()); this.finish?.(false); this.socket?.close();
  }
}
