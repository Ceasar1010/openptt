// Runs on the audio thread: takes mic audio at the device rate, resamples it to 16 kHz and
// posts 20 ms frames (320 samples, Int16) to the page. Resampling averages the input samples
// that fall into each output sample, which also filters out most aliasing.

class PttCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000; // input samples per output sample
    this.acc = 0; this.accN = 0; this.pos = 0;
    this.frame = new Int16Array(320); this.fill = 0;
    this.on = false;
    this.port.onmessage = (e) => { this.on = e.data === 'start'; if (!this.on) this.fill = 0; };
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || !this.on) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]; this.accN++; this.pos++;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        const v = Math.max(-1, Math.min(1, this.acc / this.accN));
        this.acc = 0; this.accN = 0;
        this.frame[this.fill++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        if (this.fill === 320) {
          this.port.postMessage(this.frame.slice(0));
          this.fill = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('ptt-capture', PttCapture);
