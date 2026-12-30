import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { initSecretKey } from './crypto.js';
import { lookupSession, sweepSessions } from './sessions.js';
import { MessageStore } from './store.js';
import { Relay } from './relay.js';
import { buildRoutes, HttpError } from './api.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, '..', 'public');

export function loadConfig(env = process.env) {
  const cfg = {
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    dbPath: env.DB_PATH ?? '/data/openptt.db',
    appSecret: env.APP_SECRET ?? '',
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/$/, ''),
    appName: env.APP_NAME ?? 'OpenPTT',
    adminEmail: (env.ADMIN_EMAIL ?? '').trim(),
    trustProxy: env.TRUST_PROXY === '1',
    channelMinutes: Number(env.CHANNEL_MINUTES ?? 10),
    androidUrl: env.ANDROID_DOWNLOAD_URL ?? 'https://github.com/Ceasar1010/openptt/releases/latest',
    // Shown on the Privacy and Terms pages. The person running the server is responsible for them.
    operatorName: (env.OPERATOR_NAME ?? '').trim(),
    contactEmail: (env.CONTACT_EMAIL ?? '').trim(),
    privacyUrl: (env.PRIVACY_URL ?? '').trim(),
    termsUrl: (env.TERMS_URL ?? '').trim(),
    sourceUrl: (env.SOURCE_URL ?? 'https://github.com/Ceasar1010/openptt').trim(),
  };
  if (cfg.appSecret.length < 32) throw new Error('APP_SECRET must be set to a random string of at least 32 characters (try: openssl rand -hex 32)');
  return cfg;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const COOKIE = 'ptt_session';

export function startServer(config, log = console) {
  initSecretKey(config.appSecret);
  const db = openDb(config.dbPath);
  const store = new MessageStore(db);
  const relay = new Relay({ db, store, log, channelMinutes: config.channelMinutes });
  const routes = buildRoutes({ db, relay, store, config });
  const secure = config.publicUrl.startsWith('https://');
  const sweeper = setInterval(() => sweepSessions(db), 5 * 60_000).unref();
  sweepSessions(db);

  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const url = new URL(req.url, 'http://local');
    try {
      if (url.pathname === '/healthz') return send(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      return serveStatic(res, url.pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.code, message: e.message });
      log.error('request failed', e);
      return send(res, 500, { error: 'server_error', message: 'Something went wrong.' });
    }
  });

  async function handleApi(req, res, url) {
    const match = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (!match) throw new HttpError(404, 'not_found');
    const params = {};
    const m = url.pathname.match(match.re);
    match.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });

    // Auth: Bearer token (Android app) or HttpOnly cookie (browser).
    const bearer = (req.headers.authorization ?? '').match(/^Bearer (.+)$/)?.[1];
    const cookieToken = parseCookies(req.headers.cookie)[COOKIE];
    let user = null;
    if (match.auth !== 'none') {
      user = lookupSession(db, bearer ?? cookieToken);
      if (!user) throw new HttpError(401, 'unauthorized', 'Please sign in.');
      if (match.auth === 'admin' && !user.is_admin) throw new HttpError(403, 'forbidden');
    }
    // CSRF: browser (cookie) requests that change things must come from our own origin.
    if (!bearer && req.method !== 'GET') {
      const origin = req.headers.origin;
      const allowed = config.publicUrl || `http://${req.headers.host}`;
      if (origin && origin !== allowed && origin !== `https://${req.headers.host}`) throw new HttpError(403, 'bad_origin');
      if (!(req.headers['content-type'] ?? '').startsWith('application/json') && req.method !== 'DELETE') {
        throw new HttpError(415, 'json_required');
      }
    }
    const body = req.method === 'GET' ? {} : await readJson(req);
    const result = await match.handler({
      req, user, params, body, ip: clientIp(req),
      setCookie: (s) => res.setHeader('Set-Cookie',
        `${COOKIE}=${s.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor((s.expiresAt - Date.now()) / 1000)}${secure ? '; Secure' : ''}`),
      clearCookie: () => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`),
    });
    res.setHeader('Cache-Control', 'no-store');
    send(res, 200, result);
  }

  function clientIp(req) {
    if (config.trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      if (fwd) return String(fwd).split(',')[0].trim();
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://local').pathname !== '/ws') return socket.destroy();
    // Browsers sign in with their HttpOnly session cookie, but only from our own pages: a WebSocket
    // isn't covered by SameSite, so the Origin check is what stops other sites riding the cookie.
    // Apps and devices send no cookie and authenticate with a token message instead.
    let preAuth = null;
    const cookieToken = parseCookies(req.headers.cookie)[COOKIE];
    if (cookieToken) {
      const origin = req.headers.origin;
      const ok = origin && (origin === config.publicUrl || origin === `https://${req.headers.host}` || origin === `http://${req.headers.host}`);
      if (!ok) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
      preAuth = lookupSession(db, cookieToken, ['web']) ?? false; // false = expired cookie: tell the page to sign in
    }
    relay.handleUpgrade(req, socket, head, preAuth);
  });

  server.listen(config.port, config.host, () => log.info?.(`${config.appName} listening on ${config.host}:${config.port}`));

  return {
    server, db, relay, store,
    close: () => new Promise((resolve) => { clearInterval(sweeper); relay.close(); server.close(() => { db.close(); resolve(); }); }),
  };
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new HttpError(413, 'too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
      catch { reject(new HttpError(400, 'bad_json')); }
    });
    req.on('error', reject);
  });
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function serveStatic(res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA fallback
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': ['.html', '.js', '.css', '.webmanifest'].includes(ext) ? 'no-cache' : 'public, max-age=86400' });
    res.end(data);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const app = startServer(loadConfig());
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.close().then(() => process.exit(0)));
}
