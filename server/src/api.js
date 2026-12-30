import QRCode from 'qrcode';
import { readFileSync } from 'node:fs';

/** Server version (package.json) and relay protocol version, reported at /api/config. See docs/COMPATIBILITY.md. */
const SERVER_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
export const PROTOCOL_VERSION = 1;
import {
  hashPassword, verifyPassword, dummyVerify, newTotpSecret, verifyTotp, otpauthUri,
  newRecoveryCodes, seal, unseal, sha256,
} from './crypto.js';
import { createSession, lookupSession, deleteSession } from './sessions.js';
import { getSettings, setSetting } from './db.js';

export class HttpError extends Error {
  constructor(status, code, message) { super(message ?? code); this.status = status; this.code = code; }
}
const bad = (code, msg) => new HttpError(400, code, msg);

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10 || pw.length > 200) throw bad('weak_password', 'Password must be 10-200 characters.');
}

// ---- simple in-memory rate limiter --------------------------------------------
const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return; }
  if (++b.n > max) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again later.');
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 60_000).unref();

function publicUser(u) {
  return { id: u.id, email: u.email, handle: u.handle, displayName: u.display_name, isAdmin: !!u.is_admin, dnd: !!u.dnd, createdAt: u.created_at };
}

/** Checks a TOTP code or a one-time recovery code. Consumes the code. */
function checkSecondFactor(db, user, code) {
  const c = String(code ?? '').trim().toLowerCase();
  if (/^\d{6}$/.test(c)) {
    const step = verifyTotp(unseal(user.totp_secret), c);
    if (step < 0 || step <= user.totp_last_step) return false; // wrong or replayed
    db.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, user.id);
    return true;
  }
  const codes = JSON.parse(user.recovery_codes);
  const idx = codes.indexOf(sha256(c));
  if (idx < 0) return false;
  codes.splice(idx, 1);
  db.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').run(JSON.stringify(codes), user.id);
  return true;
}

export function buildRoutes({ db, relay, store, config }) {
  const routes = [];
  const route = (method, path, opts, handler) => {
    const keys = [];
    const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, auth: opts.auth ?? 'user', handler });
  };

  // ===================== auth =====================

  route('GET', '/api/config', { auth: 'none' }, () => {
    const s = getSettings(db);
    return {
      name: config.appName, version: SERVER_VERSION, protocol: PROTOCOL_VERSION, registrationOpen: s.registration_open === '1', androidUrl: config.androidUrl,
      // Public on purpose: the Privacy page states what this server keeps.
      retention: { mode: s.retention_mode, memoryHours: Number(s.memory_ttl_hours), days: Number(s.retention_days) },
      legal: { operator: config.operatorName, contact: config.contactEmail, privacyUrl: config.privacyUrl, termsUrl: config.termsUrl },
      sourceUrl: config.sourceUrl,
    };
  });

  route('POST', '/api/auth/signup', { auth: 'none' }, async ({ body, ip }) => {
    rateLimit(`signup:${ip}`, 5, 3600_000);
    if (getSettings(db).registration_open !== '1') throw new HttpError(403, 'registration_closed', 'Sign-ups are closed on this server.');
    const email = String(body.email ?? '').trim().toLowerCase();
    const handle = String(body.handle ?? '').trim().toLowerCase();
    const displayName = String(body.displayName ?? '').trim().slice(0, 50);
    if (!EMAIL_RE.test(email)) throw bad('bad_email', 'Enter a valid email address.');
    if (!HANDLE_RE.test(handle)) throw bad('bad_handle', 'Handle: 3-20 characters, a-z, 0-9 or _.');
    if (!displayName) throw bad('bad_name', 'Enter a display name.');
    validatePassword(body.password);

    const existing = db.prepare('SELECT id, totp_enabled FROM users WHERE email = ? OR handle = ?').all(email, handle);
    // Unfinished sign-ups (no 2FA yet) can be restarted.
    for (const e of existing) {
      if (e.totp_enabled) throw bad('taken', 'That email or handle is already in use.');
      db.prepare('DELETE FROM users WHERE id = ?').run(e.id);
    }
    const secret = newTotpSecret();
    const isAdmin = config.adminEmail && email === config.adminEmail.toLowerCase() ? 1 : 0;
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO users(email, handle, display_name, pw_hash, totp_secret, is_admin, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(email, handle, displayName, await hashPassword(body.password), seal(secret), isAdmin, Date.now());
    const setup = createSession(db, Number(lastInsertRowid), 'setup');
    const uri = otpauthUri(secret, email, config.appName);
    return { setupToken: setup.token, totpSecret: secret, otpauthUri: uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 240 }) };
  });

  route('POST', '/api/auth/signup/confirm', { auth: 'none' }, ({ body, ip, setCookie }) => {
    rateLimit(`confirm:${ip}`, 20, 900_000);
    const u = lookupSession(db, body.setupToken, ['setup']);
    if (!u) throw bad('expired', 'Sign-up expired. Please start again.');
    const step = verifyTotp(unseal(u.totp_secret), body.code);
    if (step < 0) throw bad('bad_code', 'That code is not right. Check your authenticator app\'s clock and try again.');
    const codes = newRecoveryCodes();
    db.prepare('UPDATE users SET totp_enabled = 1, totp_last_step = ?, recovery_codes = ? WHERE id = ?')
      .run(step, JSON.stringify(codes.map(sha256)), u.id);
    deleteSession(db, u.sid);
    const s = createSession(db, u.id, 'web', 'Browser');
    setCookie(s);
    return { ok: true, recoveryCodes: codes };
  });

  route('POST', '/api/auth/login', { auth: 'none' }, async ({ body, ip, setCookie }) => {
    const email = String(body.email ?? '').trim().toLowerCase();
    rateLimit(`login-ip:${ip}`, 20, 900_000);
    rateLimit(`login-email:${email}`, 10, 900_000);
    const u = db.prepare('SELECT * FROM users WHERE email = ? AND totp_enabled = 1').get(email);
    const ok = u ? await verifyPassword(String(body.password ?? ''), u.pw_hash) : await dummyVerify(String(body.password ?? ''));
    if (!ok || u.disabled) throw new HttpError(401, 'bad_login', 'Email, password or code is wrong.');
    if (!body.code) return { needCode: true };
    if (!checkSecondFactor(db, u, body.code)) throw new HttpError(401, 'bad_login', 'Email, password or code is wrong.');
    const kind = body.client === 'device' ? 'device' : 'web';
    const s = createSession(db, u.id, kind, kind === 'device' ? String(body.deviceName ?? 'Android device') : 'Browser');
    if (kind === 'web') { setCookie(s); return { ok: true, user: publicUser(u) }; }
    return { ok: true, token: s.token, user: publicUser(u) };
  });

  route('POST', '/api/auth/logout', {}, ({ user, clearCookie }) => {
    deleteSession(db, user.sid);
    relay.kickSession(user.sid);
    clearCookie();
    return { ok: true };
  });

  // ===================== account =====================

  route('GET', '/api/me', {}, ({ user }) => publicUser(user));

  route('PATCH', '/api/me', {}, ({ user, body }) => {
    if (body.displayName !== undefined) {
      const n = String(body.displayName).trim().slice(0, 50);
      if (!n) throw bad('bad_name');
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(n, user.id);
    }
    if (body.dnd !== undefined) db.prepare('UPDATE users SET dnd = ? WHERE id = ?').run(body.dnd ? 1 : 0, user.id);
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id));
  });

  route('POST', '/api/me/password', {}, async ({ user, body }) => {
    rateLimit(`pw:${user.id}`, 5, 900_000);
    if (!(await verifyPassword(String(body.currentPassword ?? ''), user.pw_hash))) throw bad('bad_password', 'Current password is wrong.');
    validatePassword(body.newPassword);
    db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), user.id);
    // Sign out everywhere else.
    for (const s of db.prepare('SELECT id FROM sessions WHERE user_id = ? AND id != ?').all(user.id, user.sid)) relay.kickSession(s.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(user.id, user.sid);
    return { ok: true };
  });

  route('POST', '/api/me/recovery-codes', {}, ({ user, body }) => {
    rateLimit(`rc:${user.id}`, 5, 900_000);
    if (!checkSecondFactor(db, user, body.code)) throw bad('bad_code', 'That code is not right.');
    const codes = newRecoveryCodes();
    db.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').run(JSON.stringify(codes.map(sha256)), user.id);
    return { recoveryCodes: codes };
  });

  route('DELETE', '/api/me', {}, async ({ user, body, clearCookie }) => {
    rateLimit(`del:${user.id}`, 5, 900_000);
    if (!(await verifyPassword(String(body.password ?? ''), user.pw_hash)) || !checkSecondFactor(db, user, body.code)) {
      throw bad('bad_login', 'Password or code is wrong.');
    }
    relay.kickUser(user.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id); // cascades sessions, contacts, messages
    clearCookie();
    return { ok: true };
  });

  route('GET', '/api/sessions', {}, ({ user }) =>
    db.prepare(`SELECT id, kind, label, created_at AS createdAt, last_seen AS lastSeen FROM sessions
                WHERE user_id = ? AND kind != 'setup' ORDER BY last_seen DESC`).all(user.id)
      .map((s) => ({ ...s, current: s.id === user.sid })));

  route('DELETE', '/api/sessions/:id', {}, ({ user, params }) => {
    const r = db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(params.id, user.id);
    if (r.changes) relay.kickSession(params.id);
    return { ok: true };
  });

  // ===================== contacts =====================

  route('GET', '/api/contacts', {}, ({ user }) => {
    const rows = db.prepare(`
      SELECT u.id, u.handle, u.display_name, c.nickname, c.allow_direct, c.blocked, c.created_at,
             r.owner_id IS NOT NULL AS mutual, COALESCE(r.allow_direct, 0) AS they_allow_direct
      FROM contacts c JOIN users u ON u.id = c.contact_id
      LEFT JOIN contacts r ON r.owner_id = c.contact_id AND r.contact_id = c.owner_id
      WHERE c.owner_id = ? ORDER BY COALESCE(NULLIF(c.nickname, ''), u.display_name) COLLATE NOCASE`).all(user.id);
    const requests = db.prepare(`
      SELECT u.id, u.handle, u.display_name, c.created_at FROM contacts c JOIN users u ON u.id = c.owner_id
      WHERE c.contact_id = ? AND NOT EXISTS (SELECT 1 FROM contacts x WHERE x.owner_id = ? AND x.contact_id = c.owner_id)
      ORDER BY c.created_at DESC`).all(user.id, user.id);
    return {
      contacts: rows.map((r) => ({
        id: r.id, handle: r.handle, displayName: r.display_name, nickname: r.nickname,
        allowDirect: !!r.allow_direct, blocked: !!r.blocked, mutual: !!r.mutual,
        // Whether THEY let ME talk straight through (so the app knows if pressing will talk or beep).
        canTalkDirect: !!r.mutual && !!r.they_allow_direct,
        online: !!r.mutual && !r.blocked && relay.isOnline(r.id),
      })),
      requests: requests.map((r) => ({ id: r.id, handle: r.handle, displayName: r.display_name, createdAt: r.created_at })),
    };
  });

  route('POST', '/api/contacts', {}, ({ user, body }) => {
    rateLimit(`addc:${user.id}`, 30, 3600_000);
    const handle = String(body.handle ?? '').trim().toLowerCase().replace(/^@/, '');
    const target = db.prepare('SELECT id FROM users WHERE handle = ? AND totp_enabled = 1 AND disabled = 0').get(handle);
    if (!target) throw new HttpError(404, 'not_found', 'No one with that handle.');
    if (target.id === user.id) throw bad('self', 'That is you.');
    db.prepare('INSERT OR IGNORE INTO contacts(owner_id, contact_id, created_at) VALUES (?, ?, ?)').run(user.id, target.id, Date.now());
    relay.notify(target.id, { type: 'contacts_changed' });
    relay.notify(user.id, { type: 'contacts_changed' });
    return { ok: true };
  });

  route('PATCH', '/api/contacts/:id', {}, ({ user, params, body }) => {
    const id = Number(params.id);
    const sets = []; const vals = [];
    if (body.nickname !== undefined) { sets.push('nickname = ?'); vals.push(String(body.nickname).trim().slice(0, 50)); }
    if (body.allowDirect !== undefined) { sets.push('allow_direct = ?'); vals.push(body.allowDirect ? 1 : 0); }
    if (body.blocked !== undefined) { sets.push('blocked = ?'); vals.push(body.blocked ? 1 : 0); }
    if (!sets.length) throw bad('nothing_to_change');
    const r = db.prepare(`UPDATE contacts SET ${sets.join(', ')} WHERE owner_id = ? AND contact_id = ?`).run(...vals, user.id, id);
    if (!r.changes) throw new HttpError(404, 'not_found');
    relay.notify(id, { type: 'contacts_changed' });
    relay.notify(user.id, { type: 'contacts_changed' });
    return { ok: true };
  });

  route('DELETE', '/api/contacts/:id', {}, ({ user, params }) => {
    const id = Number(params.id);
    db.prepare('DELETE FROM contacts WHERE owner_id = ? AND contact_id = ?').run(user.id, id);
    relay.notify(id, { type: 'contacts_changed' });
    relay.notify(user.id, { type: 'contacts_changed' });
    return { ok: true };
  });

  // Declining a request removes THEIR row pointing at me.
  route('DELETE', '/api/contacts/requests/:id', {}, ({ user, params }) => {
    db.prepare('DELETE FROM contacts WHERE owner_id = ? AND contact_id = ?').run(Number(params.id), user.id);
    return { ok: true };
  });

  // ===================== admin =====================

  route('GET', '/api/admin/overview', { auth: 'admin' }, () => ({
    settings: getSettings(db),
    stats: {
      users: db.prepare('SELECT COUNT(*) AS n FROM users WHERE totp_enabled = 1').get().n,
      online: relay.onlineCount(),
      messages: store.stats(),
    },
  }));

  route('PUT', '/api/admin/settings', { auth: 'admin' }, ({ body }) => {
    if (body.registration_open !== undefined) setSetting(db, 'registration_open', body.registration_open ? '1' : '0');
    if (body.retention_mode !== undefined) {
      if (!['none', 'memory', 'disk'].includes(body.retention_mode)) throw bad('bad_mode');
      setSetting(db, 'retention_mode', body.retention_mode);
    }
    if (body.memory_ttl_hours !== undefined) setSetting(db, 'memory_ttl_hours', clampInt(body.memory_ttl_hours, 1, 168));
    if (body.retention_days !== undefined) setSetting(db, 'retention_days', clampInt(body.retention_days, 1, 365));
    store.sweep();
    return { settings: getSettings(db) };
  });

  route('POST', '/api/admin/purge-messages', { auth: 'admin' }, () => { store.purgeAll(); return { ok: true }; });

  route('GET', '/api/admin/users', { auth: 'admin' }, () =>
    db.prepare(`SELECT id, email, handle, display_name AS displayName, is_admin AS isAdmin, disabled, created_at AS createdAt
                FROM users WHERE totp_enabled = 1 ORDER BY created_at DESC`).all()
      .map((u) => ({ ...u, isAdmin: !!u.isAdmin, disabled: !!u.disabled, online: relay.isOnline(u.id) })));

  route('PATCH', '/api/admin/users/:id', { auth: 'admin' }, async ({ user, params, body }) => {
    const id = Number(params.id);
    if (id === user.id && (body.disabled || body.isAdmin === false)) throw bad('self', 'You cannot disable or demote yourself.');
    if (body.disabled !== undefined) {
      db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(body.disabled ? 1 : 0, id);
      if (body.disabled) { relay.kickUser(id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); }
    }
    if (body.isAdmin !== undefined) db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(body.isAdmin ? 1 : 0, id);
    let tempPassword;
    if (body.resetPassword) {
      // Lost password: admin sets a temporary one. 2FA is still required to sign in.
      tempPassword = Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('base64url');
      db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(await hashPassword(tempPassword), id);
      relay.kickUser(id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    return { ok: true, tempPassword };
  });

  route('DELETE', '/api/admin/users/:id', { auth: 'admin' }, ({ user, params }) => {
    const id = Number(params.id);
    if (id === user.id) throw bad('self', 'Delete your own account from the Account page.');
    relay.kickUser(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { ok: true };
  });

  return routes;
}

function clampInt(v, min, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw bad('bad_number');
  return Math.min(max, Math.max(min, n));
}
