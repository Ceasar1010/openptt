import { getSettings } from './db.js';
import { randomId } from './crypto.js';

/**
 * Holds voice/text messages for people who are offline (or who were sent a "voicemail").
 * Where they live depends on the admin's retention_mode:
 *   none   -> never kept; put() returns null and the sender is told the person is unreachable
 *   memory -> RAM only, deleted on delivery or after memory_ttl_hours, gone on restart
 *   disk   -> SQLite, kept retention_days (even after delivery) for the admin's records
 */
export class MessageStore {
  constructor(db) {
    this.db = db;
    this.mem = new Map(); // id -> msg
  }

  mode() { return getSettings(this.db).retention_mode; }

  canStore() { return this.mode() !== 'none'; }

  /** @returns {object|null} the stored message (with id) or null if storing is off */
  put({ from, to, kind, codec = '', body }) {
    const msg = { id: randomId(), from, to, kind, codec, body, createdAt: Date.now() };
    const mode = this.mode();
    if (mode === 'none') return null;
    if (mode === 'disk') {
      this.db.prepare(`INSERT INTO messages(id, from_id, to_id, kind, codec, body, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(msg.id, from, to, kind, codec, kind === 'text' ? Buffer.from(body, 'utf8') : body, msg.createdAt);
    } else {
      this.mem.set(msg.id, msg);
    }
    return msg;
  }

  pendingFor(userId) {
    const fromMem = [...this.mem.values()].filter((m) => m.to === userId);
    const fromDisk = this.db.prepare(
      'SELECT * FROM messages WHERE to_id = ? AND delivered_at IS NULL ORDER BY created_at').all(userId)
      .map((r) => ({
        id: r.id, from: r.from_id, to: r.to_id, kind: r.kind, codec: r.codec, createdAt: r.created_at,
        body: r.kind === 'text' ? Buffer.from(r.body).toString('utf8') : Buffer.from(r.body),
      }));
    return [...fromMem, ...fromDisk].sort((a, b) => a.createdAt - b.createdAt);
  }

  ack(userId, id) {
    const m = this.mem.get(id);
    if (m && m.to === userId) { this.mem.delete(id); return; }
    this.db.prepare('UPDATE messages SET delivered_at = ? WHERE id = ? AND to_id = ?').run(Date.now(), id, userId);
  }

  sweep() {
    const s = getSettings(this.db);
    const memCutoff = Date.now() - Number(s.memory_ttl_hours) * 3600_000;
    for (const [id, m] of this.mem) if (m.createdAt < memCutoff) this.mem.delete(id);
    const diskCutoff = Date.now() - Number(s.retention_days) * 86400_000;
    this.db.prepare('DELETE FROM messages WHERE created_at < ?').run(diskCutoff);
    if (s.retention_mode !== 'disk') {
      // Retention was turned off: drop anything already delivered.
      this.db.prepare('DELETE FROM messages WHERE delivered_at IS NOT NULL').run();
    }
  }

  purgeAll() {
    this.mem.clear();
    this.db.prepare('DELETE FROM messages').run();
  }

  stats() {
    const disk = this.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
    return { inMemory: this.mem.size, onDisk: disk };
  }
}
