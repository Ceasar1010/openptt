import { WebSocketServer } from 'ws';
import { lookupSession } from './sessions.js';
import { randomId } from './crypto.js';

// Audio is 16 kHz mono G.711 mu-law (8 bits per sample) => 16 000 bytes per second.
const BYTES_PER_SEC = 16_000;
const MAX_LIVE_SECONDS = 120;
const MAX_MESSAGE_SECONDS = 60;
const MAX_TEXT = 2000;
const AUTH_TIMEOUT_MS = 10_000;

const FRAME_AUDIO = 0x01;

/**
 * The relay. Every client keeps one WebSocket open (TLS is terminated by the reverse proxy).
 * Control messages are JSON text frames; audio is binary frames.
 * Live audio is forwarded frame-by-frame and never written anywhere.
 */
export class Relay {
  constructor({ db, store, log, channelMinutes = 10 }) {
    this.db = db;
    this.store = store;
    this.log = log;
    this.channelMs = channelMinutes * 60_000;
    this.conns = new Map();     // userId -> Set<conn>
    this.channels = new Map();  // "a:b" -> expiresAt  (open two-way channel after a beep is accepted)
    this.beeps = new Map();     // "caller:target" -> ts (pending beeps awaiting a response)
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
    this.wss.on('connection', (ws, req, preAuth) => this.#onConnection(ws, preAuth));
    this.sweeper = setInterval(() => this.#sweep(), 30_000).unref();
  }

  /** [preAuth]: user already authenticated by the browser's session cookie (checked in index.js). */
  handleUpgrade(req, socket, head, preAuth = null) {
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req, preAuth));
  }

  isOnline(userId) { return (this.conns.get(userId)?.size ?? 0) > 0; }
  onlineCount() { return this.conns.size; }

  /** Tell a user's apps something changed (e.g. contacts). */
  notify(userId, msg) { this.#sendUser(userId, msg); }

  kickSession(sessionId) {
    for (const set of this.conns.values()) for (const c of set) if (c.sid === sessionId) c.ws.close(4001, 'session revoked');
  }

  kickUser(userId) {
    for (const c of this.conns.get(userId) ?? []) c.ws.close(4001, 'account disabled');
  }

  // ---------------------------------------------------------------------------

  #onConnection(ws, preAuth = null) {
    const conn = { ws, userId: null, sid: null, talk: null, alive: true };
    const authTimer = setTimeout(() => ws.close(4000, 'auth timeout'), AUTH_TIMEOUT_MS);
    ws.on('pong', () => { conn.alive = true; });
    if (preAuth === false) {
      clearTimeout(authTimer);
      this.#send(conn, { type: 'auth_failed' });
      return ws.close(4001, 'session expired');
    }
    if (preAuth) {
      clearTimeout(authTimer);
      conn.userId = preAuth.id; conn.sid = preAuth.sid;
      this.#attach(conn, preAuth);
    }

    ws.on('message', (data, isBinary) => {
      try {
        if (!conn.userId) {
          if (isBinary) return ws.close(4000, 'auth first');
          const m = JSON.parse(data.toString());
          if (m.type !== 'auth') return ws.close(4000, 'auth first');
          const user = lookupSession(this.db, m.token, ['device', 'web']);
          if (!user) { this.#send(conn, { type: 'auth_failed' }); return ws.close(4001, 'bad token'); }
          clearTimeout(authTimer);
          conn.userId = user.id; conn.sid = user.sid;
          this.#attach(conn, user);
          return;
        }
        if (isBinary) this.#onAudio(conn, data);
        else this.#onControl(conn, JSON.parse(data.toString()));
      } catch (e) {
        this.log.warn('relay message error', e.message);
        this.#send(conn, { type: 'error', error: 'bad_request' });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (!conn.userId) return;
      if (conn.talk) this.#endTalk(conn);
      const set = this.conns.get(conn.userId);
      set?.delete(conn);
      if (set && set.size === 0) {
        this.conns.delete(conn.userId);
        this.#broadcastPresence(conn.userId, false);
      }
    });
  }

  #attach(conn, user) {
    const first = !this.isOnline(user.id);
    if (!this.conns.has(user.id)) this.conns.set(user.id, new Set());
    this.conns.get(user.id).add(conn);
    this.#send(conn, {
      type: 'ready', userId: user.id, handle: user.handle, displayName: user.display_name,
      online: this.#mutualIds(user.id).filter((id) => this.isOnline(id)),
    });
    for (const m of this.store.pendingFor(user.id)) this.#send(conn, this.#messageEnvelope(m));
    if (first) this.#broadcastPresence(user.id, true);
  }

  #onControl(conn, m) {
    const me = conn.userId;
    switch (m.type) {
      case 'ping': return this.#send(conn, { type: 'pong', t: m.t });

      case 'beep': {
        const to = Number(m.to);
        const rel = this.#relation(me, to);
        if (!rel.ok) return this.#send(conn, { type: 'beep_result', to, status: rel.reason });
        return this.#send(conn, { type: 'beep_result', to, status: this.#beep(me, to) });
      }

      case 'beep_response': {
        // Recipient answers a beep: accept (open live channel) | voicemail | decline
        const caller = Number(m.to);
        const key = `${caller}:${me}`;
        if (!this.beeps.has(key)) return this.#send(conn, { type: 'error', error: 'no_pending_beep' });
        this.beeps.delete(key);
        const action = ['accept', 'voicemail', 'decline'].includes(m.action) ? m.action : 'decline';
        if (action === 'accept') this.channels.set(pairKey(me, caller), Date.now() + this.channelMs);
        this.#sendUser(caller, { type: 'beep_answer', from: me, action, channelMinutes: this.channelMs / 60_000 });
        // Let the recipient's other devices stop ringing.
        this.#sendUser(me, { type: 'beep_handled', from: caller, action });
        return;
      }

      case 'talk_start': return this.#startTalk(conn, Number(m.to), m.mode === 'message' ? 'message' : 'auto');
      case 'talk_end': return this.#endTalk(conn);

      case 'text': {
        const to = Number(m.to);
        const body = String(m.body ?? '').slice(0, MAX_TEXT);
        if (!body.trim()) return;
        const rel = this.#relation(me, to);
        if (!rel.ok) return this.#send(conn, { type: 'text_result', to, status: rel.reason });
        return this.#send(conn, { type: 'text_result', to, status: this.#deliver({ from: me, to, kind: 'text', body }) });
      }

      case 'ack': return this.store.ack(me, String(m.id));

      default: return this.#send(conn, { type: 'error', error: 'unknown_type' });
    }
  }

  // ---- talking ---------------------------------------------------------------

  #startTalk(conn, to, requested) {
    const me = conn.userId;
    if (conn.talk) this.#endTalk(conn);
    const rel = this.#relation(me, to);
    if (!rel.ok) return this.#send(conn, { type: 'talk_denied', to, reason: rel.reason });

    const online = this.isOnline(to);
    const dnd = rel.target.dnd === 1;
    const liveAllowed = rel.allowDirect || this.#channelOpen(me, to);

    let mode;
    if (requested === 'message') mode = 'message';
    else if (online && !dnd && liveAllowed) mode = 'live';
    else if (online && !dnd) {
      // Not allowed to talk straight through: pressing the button "beeps" them instead.
      this.#beep(me, to);
      return this.#send(conn, { type: 'talk_denied', to, reason: 'beeped' });
    } else mode = 'message';

    if (mode === 'message' && !this.store.canStore() && !online) {
      return this.#send(conn, { type: 'talk_denied', to, reason: 'offline' });
    }

    const id = randomId(8);
    conn.talk = { id, to, mode, chunks: [], bytes: 0, startedAt: Date.now() };
    if (mode === 'live') {
      this.#touchChannel(me, to);
      this.#sendUser(to, { type: 'talk_start', from: me, talkId: id, codec: 'mulaw16k' });
    }
    this.#send(conn, { type: 'talk_granted', to, talkId: id, mode, codec: 'mulaw16k',
      maxSeconds: mode === 'live' ? MAX_LIVE_SECONDS : MAX_MESSAGE_SECONDS });
  }

  #onAudio(conn, data) {
    const t = conn.talk;
    if (!t || data.length < 2 || data[0] !== FRAME_AUDIO) return;
    const payload = data.subarray(1);
    t.bytes += payload.length;
    const limit = (t.mode === 'live' ? MAX_LIVE_SECONDS : MAX_MESSAGE_SECONDS) * BYTES_PER_SEC;
    if (t.bytes > limit) { this.#send(conn, { type: 'talk_limit' }); return this.#endTalk(conn); }
    if (t.mode === 'live') {
      const out = Buffer.allocUnsafe(5 + payload.length);
      out[0] = FRAME_AUDIO;
      out.writeUInt32BE(conn.userId, 1);
      payload.copy(out, 5);
      for (const c of this.conns.get(t.to) ?? []) if (c.ws.readyState === 1) c.ws.send(out, { binary: true });
    } else {
      t.chunks.push(Buffer.from(payload));
    }
  }

  #endTalk(conn) {
    const t = conn.talk;
    if (!t) return;
    conn.talk = null;
    if (t.mode === 'live') {
      this.#touchChannel(conn.userId, t.to);
      this.#sendUser(t.to, { type: 'talk_end', from: conn.userId, talkId: t.id });
      return this.#send(conn, { type: 'talk_done', talkId: t.id, to: t.to });
    }
    if (t.bytes < BYTES_PER_SEC / 4) return this.#send(conn, { type: 'talk_done', talkId: t.id, to: t.to, status: 'too_short' });
    const status = this.#deliver({ from: conn.userId, to: t.to, kind: 'voice', codec: 'mulaw16k', body: Buffer.concat(t.chunks) });
    this.#send(conn, { type: 'talk_done', talkId: t.id, to: t.to, status });
  }

  // ---- helpers ---------------------------------------------------------------

  /** Deliver a voice/text message now if online, otherwise hand it to the store. */
  #deliver({ from, to, kind, codec, body }) {
    const stored = this.store.put({ from, to, kind, codec, body });
    if (this.isOnline(to)) {
      const msg = stored ?? { id: randomId(), from, to, kind, codec, body, createdAt: Date.now(), ephemeral: true };
      this.#sendUser(to, this.#messageEnvelope(msg));
      return 'delivered';
    }
    return stored ? 'queued' : 'offline';
  }

  #messageEnvelope(m) {
    return m.kind === 'voice'
      ? { type: 'voice_message', id: m.id, from: m.from, createdAt: m.createdAt, codec: m.codec, data: m.body.toString('base64'), ephemeral: !!m.ephemeral }
      : { type: 'text_message', id: m.id, from: m.from, createdAt: m.createdAt, body: m.body, ephemeral: !!m.ephemeral };
  }

  #beep(from, to) {
    if (!this.isOnline(to)) return 'offline';
    const target = this.db.prepare('SELECT dnd FROM users WHERE id = ?').get(to);
    if (target?.dnd) return 'dnd';
    const key = `${from}:${to}`;
    const last = this.beeps.get(key);
    if (last && Date.now() - last < 3000) return 'ringing'; // debounce repeated presses
    this.beeps.set(key, Date.now());
    this.#sendUser(to, { type: 'beep', from });
    return 'ringing';
  }

  /** Both people must have each other as contacts, and the target must not have blocked the caller. */
  #relation(me, to) {
    if (!Number.isInteger(to) || to === me) return { ok: false, reason: 'invalid' };
    const row = this.db.prepare(`
      SELECT t.allow_direct, t.blocked, u.dnd, u.disabled,
             EXISTS(SELECT 1 FROM contacts WHERE owner_id = ? AND contact_id = ?) AS mine
      FROM contacts t JOIN users u ON u.id = t.owner_id
      WHERE t.owner_id = ? AND t.contact_id = ?`).get(me, to, to, me);
    if (!row || !row.mine) return { ok: false, reason: 'not_contact' };
    // A blocked caller is told the person is offline, so blocking is not revealed.
    if (row.blocked || row.disabled) return { ok: false, reason: 'offline' };
    return { ok: true, allowDirect: row.allow_direct === 1, target: row };
  }

  #mutualIds(userId) {
    return this.db.prepare(`
      SELECT a.contact_id AS id FROM contacts a
      JOIN contacts b ON b.owner_id = a.contact_id AND b.contact_id = a.owner_id
      WHERE a.owner_id = ? AND b.blocked = 0 AND a.blocked = 0`).all(userId).map((r) => r.id);
  }

  #broadcastPresence(userId, online) {
    for (const id of this.#mutualIds(userId)) this.#sendUser(id, { type: 'presence', userId, online });
  }

  #channelOpen(a, b) {
    const exp = this.channels.get(pairKey(a, b));
    return !!exp && exp > Date.now();
  }

  #touchChannel(a, b) {
    if (this.#channelOpen(a, b)) this.channels.set(pairKey(a, b), Date.now() + this.channelMs);
  }

  #sendUser(userId, msg) {
    for (const c of this.conns.get(userId) ?? []) this.#send(c, msg);
  }

  #send(conn, msg) {
    if (conn.ws.readyState === 1) conn.ws.send(JSON.stringify(msg));
  }

  #sweep() {
    const now = Date.now();
    for (const [k, exp] of this.channels) if (exp < now) this.channels.delete(k);
    for (const [k, ts] of this.beeps) if (now - ts > 120_000) this.beeps.delete(k);
    for (const set of this.conns.values()) {
      for (const c of set) {
        if (!c.alive) { c.ws.terminate(); continue; }
        c.alive = false;
        c.ws.ping();
      }
    }
    this.store.sweep();
  }

  close() {
    clearInterval(this.sweeper);
    for (const c of this.wss.clients) c.terminate();
    this.wss.close();
  }
}

const pairKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
