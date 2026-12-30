import { randomId, randomToken, sha256 } from './crypto.js';

const TTL = {
  web: 7 * 86400_000,       // browser portal
  device: 180 * 86400_000,  // Android app (revocable from the portal)
  setup: 30 * 60_000,       // between "sign up" and "confirm 2FA"
};

export function createSession(db, userId, kind, label = '') {
  const token = randomToken();
  const id = randomId();
  const now = Date.now();
  db.prepare(`INSERT INTO sessions(id, token_hash, user_id, kind, label, created_at, expires_at, last_seen)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, sha256(token), userId, kind, String(label).slice(0, 80), now, now + TTL[kind], now);
  return { id, token, expiresAt: now + TTL[kind] };
}

/** Looks up a live session + its user. kinds = allowed session kinds. */
export function lookupSession(db, token, kinds = ['web', 'device']) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const row = db.prepare(`
    SELECT s.id AS sid, s.kind, s.expires_at, s.last_seen, u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?`).get(sha256(token));
  if (!row || !kinds.includes(row.kind)) return null;
  const now = Date.now();
  if (row.expires_at < now || row.disabled) return null;
  if (row.kind !== 'setup' && !row.totp_enabled) return null;
  if (now - row.last_seen > 60_000) {
    // Sliding expiry for active sessions.
    db.prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE id = ?').run(now, now + TTL[row.kind], row.sid);
  }
  return row;
}

export function deleteSession(db, id) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function sweepSessions(db) {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  // Sign-ups that never finished 2FA setup within an hour are removed entirely.
  db.prepare('DELETE FROM users WHERE totp_enabled = 0 AND created_at < ?').run(now - 3600_000);
}
