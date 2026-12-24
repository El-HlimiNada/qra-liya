// Runs next to the sound card: makes the microphone sound 16 kHz, 16 bits, in pieces of about 0.1 second.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.sum = 0; this.count = 0; this.next = this.step; this.at = 0; this.out = new Int16Array(1600); this.size = 0; this.peak = 0; }
  process([[input]]) {
    for (const s of input || []) {
      this.sum += s; this.count++; this.at++;
      if (this.at < this.next) continue;
      this.next += this.step;
      const mean = this.sum / this.count; this.sum = this.count = 0; this.peak = Math.max(this.peak, Math.abs(mean));
      this.out[this.size++] = Math.max(-1, Math.min(1, mean)) * 32767;
      if (this.size === 1600) { this.port.postMessage({ sound: this.out.slice().buffer, peak: this.peak }); this.size = 0; this.peak = 0; }
    }
    return true;
  }
}
registerProcessor("mic", Mic);
