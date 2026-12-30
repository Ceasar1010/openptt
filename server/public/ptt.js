// OpenPTT in the browser: the relay connection, microphone and playback. Speaks the same
// protocol as the Android app (docs/PROTOCOL.md): JSON control frames and 16 kHz µ-law audio.

// ---------- µ-law (G.711) ----------
const DECODE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff, sign = u & 0x80, exp = (u >> 4) & 7, mant = u & 0x0f;
  const s = (((mant << 3) + 0x84) << exp) - 0x84;
  DECODE[i] = sign ? -s : s;
}
function encodeMulaw(pcm, out, offset) {
  for (let i = 0; i < pcm.length; i++) {
    let s = pcm[i];
    const sign = s < 0 ? 0x80 : 0;
    if (sign) s = -s;
    if (s > 32635) s = 32635;
    s += 0x84;
    let exp = 7;
    for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
    out[offset + i] = ~(sign | (exp << 4) | ((s >> (exp + 3)) & 0x0f)) & 0xff;
  }
}
export function decodeMulaw(bytes) {
  const f = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) f[i] = DECODE[bytes[i]] / 32768;
  return f;
}

/**
 * One relay connection for this browser tab. Emits events through [on]:
 *   state(online|connecting|offline|signedout), ready, presence, contacts, talk (state object),
 *   incoming({from, talking}), beep(from), beepGone(from), beepAnswer({from, action}),
 *   message(item), notice(text), ping(ms)
 */
export class WebPtt {
  constructor(on) {
    this.on = on;
    this.ws = null; this.retry = 0; this.stopped = false;
    this.online = new Set();
    this.talk = { state: 'idle' }; // idle | requesting | talking
    this.ctx = null; this.mic = null; this.node = null; this.nextPlay = 0;
  }

  // ---------- connection ----------
  connect() {
    this.stopped = false;
    this.on.state('connecting');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onmessage = (e) => (typeof e.data === 'string' ? this.#control(JSON.parse(e.data)) : this.#audio(e.data));
    ws.onclose = (e) => {
      clearInterval(this.pinger);
      this.#stopCapture();
      if (this.talk.state !== 'idle') this.#setTalk({ state: 'idle' });
      if (e.code === 4001) { this.stopped = true; return this.on.state('signedout'); }
      this.on.state('offline');
      if (!this.stopped) setTimeout(() => this.connect(), Math.min(30, 2 ** this.retry++) * 1000);
    };
  }

  close() { this.stopped = true; clearInterval(this.pinger); this.ws?.close(); this.#releaseMic(); }

  #send(obj) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; } return false; }

  #control(m) {
    switch (m.type) {
      case 'ready':
        this.retry = 0;
        this.online = new Set(m.online);
        this.on.state('online'); this.on.ready(m);
        clearInterval(this.pinger);
        this.pinger = setInterval(() => this.#send({ type: 'ping', t: performance.now() }), 5000);
        this.#send({ type: 'ping', t: performance.now() });
        break;
      case 'pong': this.on.ping(Math.max(0, Math.round(performance.now() - m.t))); break;
      case 'presence': m.online ? this.online.add(m.userId) : this.online.delete(m.userId); this.on.presence(); break;
      case 'contacts_changed': this.on.contacts(); break;
      case 'talk_granted':
        if (this.talk.state !== 'requesting') { this.#send({ type: 'talk_end' }); break; } // released early
        this.#setTalk({ state: 'talking', to: m.to, mode: m.mode });
        this.rec = m.mode === 'message' ? [] : null; // keep our own voice message for the chat bubble
        this.talkSince = performance.now();
        this.#startCapture();
        this.#tone(880, 0.08);
        break;
      case 'talk_denied':
        this.#setTalk({ state: 'idle' });
        this.on.notice({ beeped: 'Beeped. They choose to talk, send you to voicemail, or ignore.',
          offline: 'They are offline and this server keeps no messages.', not_contact: 'You are not contacts with them.' }[m.reason] ?? 'Could not talk.');
        break;
      case 'talk_limit': this.release(); this.on.notice('Time limit reached.'); break;
      case 'talk_done': {
        const chunks = this.rec; this.rec = null;
        if (m.status === 'too_short') this.on.notice('Too short. Hold a little longer.');
        else if (m.status && chunks?.length) {
          const audio = new Uint8Array(chunks.length * 320); chunks.forEach((c, i) => audio.set(c, i * 320));
          this.on.sent?.({ to: m.to, status: m.status, audio });
        }
        break;
      }
      case 'talk_start': this.on.incoming({ from: m.from, talking: true }); this.nextPlay = 0; break;
      case 'talk_end': this.on.incoming({ from: m.from, talking: false }); break;
      case 'beep': this.on.beep(m.from); this.ring(); break;
      case 'beep_handled': this.on.beepGone(m.from); break;
      case 'beep_result':
        this.on.notice({ ringing: 'Beep sent.', offline: 'They are offline.', dnd: 'They are on do not disturb.' }[m.status] ?? 'Could not beep.');
        break;
      case 'beep_answer': this.on.beepAnswer(m); break;
      case 'voice_message':
      case 'text_message': {
        const item = { id: m.id, from: m.from, at: m.createdAt, kind: m.type === 'voice_message' ? 'voice' : 'text', body: m.body,
          audio: m.data ? Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)) : null };
        if (!m.ephemeral) this.#send({ type: 'ack', id: m.id });
        this.on.message(item);
        break;
      }
      case 'text_result': this.on.textResult?.(m); break;
    }
  }

  #setTalk(t) { this.talk = t; this.on.talk(t); }

  // ---------- actions ----------
  /** Hold to talk ([message] = record a voice message instead). Returns false if it can't start. */
  async press(to, message = false) {
    if (this.talk.state !== 'idle') return false;
    this.held = true;
    if (!(await this.ensureMic())) return false;
    if (!this.held) return false; // let go while the browser was asking for the mic
    this.#setTalk({ state: 'requesting', to });
    if (!this.#send({ type: 'talk_start', to, mode: message ? 'message' : 'auto' })) { this.#setTalk({ state: 'idle' }); this.on.notice('Not connected.'); }
    return true;
  }

  release() {
    this.held = false;
    const t = this.talk;
    if (t.state === 'requesting') { this.#setTalk({ state: 'idle' }); return; } // talk_granted handler ends it
    if (t.state !== 'talking') return;
    this.#stopCapture();
    this.#send({ type: 'talk_end' });
    if (t.mode !== 'message') this.on.talked?.({ to: t.to, seconds: Math.max(1, Math.round((performance.now() - this.talkSince) / 1000)) });
    this.#tone(660, 0.08);
    this.#setTalk({ state: 'idle' });
  }

  beep(to) { this.#send({ type: 'beep', to }); }
  answer(from, action) { this.#send({ type: 'beep_response', to: from, action }); }
  /** Sends a text; returns false if not connected. */
  text(to, body) { return body.trim() ? this.#send({ type: 'text', to, body: body.trim() }) : false; }

  // ---------- audio ----------
  /** Creates the audio context; must first run inside a click so browsers allow sound. */
  async unlock() {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
    return this.ctx.state === 'running';
  }
  get soundReady() { return this.ctx?.state === 'running'; }

  async ensureMic() {
    await this.unlock();
    if (this.node) return true;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch {
      this.on.notice('Microphone blocked. Allow it in the browser’s site settings (the icon left of the address).');
      return false;
    }
    await this.ctx.audioWorklet.addModule('/ptt-worklet.js');
    this.node = new AudioWorkletNode(this.ctx, 'ptt-capture');
    const frame = new Uint8Array(321); frame[0] = 1;
    this.node.port.onmessage = (e) => {
      if (this.talk.state !== 'talking' || this.ws?.readyState !== 1) return;
      encodeMulaw(e.data, frame, 1);
      this.ws.send(frame);
      if (this.rec && this.talk.mode === 'message') this.rec.push(frame.slice(1));
    };
    this.ctx.createMediaStreamSource(this.mic).connect(this.node);
    // The node must reach the output to keep running; a muted gain keeps the mic out of the speakers.
    const mute = this.ctx.createGain(); mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);
    return true;
  }

  #startCapture() { this.node?.port.postMessage('start'); }
  #stopCapture() { this.node?.port.postMessage('stop'); }
  #releaseMic() { this.mic?.getTracks().forEach((t) => t.stop()); this.mic = null; this.node = null; }

  #audio(buf) {
    const b = new Uint8Array(buf);
    if (b.length < 6 || b[0] !== 1) return;
    this.playMulaw(b.subarray(5));
  }

  /** Plays µ-law audio, queued behind anything already playing (a small jitter buffer for live talk). */
  playMulaw(bytes) {
    if (!this.soundReady) return;
    const pcm = decodeMulaw(bytes);
    const buf = this.ctx.createBuffer(1, pcm.length, 16000);
    buf.copyToChannel(pcm, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.nextPlay < now) this.nextPlay = now + 0.12;
    src.start(this.nextPlay);
    this.nextPlay += buf.duration;
  }

  #tone(freq, secs, at = 0) {
    if (!this.soundReady) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const t = this.ctx.currentTime + at;
    o.frequency.value = freq; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs);
    o.connect(g).connect(this.ctx.destination); o.start(t); o.stop(t + secs);
  }
  ring() { for (let i = 0; i < 3; i++) { this.#tone(988, 0.12, i * 0.3); this.#tone(1319, 0.12, i * 0.3 + 0.13); } }
}
