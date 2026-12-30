import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import WebSocket from 'ws';
import { startServer, loadConfig } from '../src/index.js';
import { hotp, currentStep } from '../src/crypto.js';

let app, base;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openptt-'));
const quiet = { info() {}, warn() {}, error: console.error };

before(async () => {
  app = startServer(loadConfig({ APP_SECRET: 'x'.repeat(40), DB_PATH: path.join(tmp, 't.db'), PORT: '0', HOST: '127.0.0.1', ADMIN_EMAIL: 'alice@example.com' }), quiet);
  await new Promise((r) => app.server.once('listening', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function api(method, p, body, token) {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json(), headers: r.headers };
}

const accounts = {};
async function makeUser(handle) {
  const email = `${handle}@example.com`;
  const s = await api('POST', '/api/auth/signup', { email, handle, displayName: handle, password: 'correct horse battery' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const secret = s.body.totpSecret;
  const c = await api('POST', '/api/auth/signup/confirm', { setupToken: s.body.setupToken, code: hotp(secret, currentStep()) });
  assert.equal(c.status, 200);
  assert.equal(c.body.recoveryCodes.length, 8);
  // Login must use a new time step (replay protection), so use a recovery code here.
  const l = await api('POST', '/api/auth/login', { email, password: 'correct horse battery', code: c.body.recoveryCodes[0], client: 'device' });
  assert.equal(l.status, 200, JSON.stringify(l.body));
  accounts[handle] = { token: l.body.token, id: l.body.user.id, secret, user: l.body.user };
  return accounts[handle];
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    const inbox = []; const waiters = [];
    ws.on('message', (d, bin) => {
      const m = bin ? { type: 'audio', from: d.readUInt32BE(1), bytes: d.length - 5 } : JSON.parse(d.toString());
      const i = waiters.findIndex((w) => w.pred(m));
      if (i >= 0) waiters.splice(i, 1)[0].resolve(m); else inbox.push(m);
    });
    const next = (pred, ms = 2000) => {
      const i = inbox.findIndex(pred);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => { const w = { pred, resolve: res }; waiters.push(w); setTimeout(() => rej(new Error('timeout')), ms); });
    };
    const type = (t) => next((m) => m.type === t);
    ws.on('open', () => { ws.send(JSON.stringify({ type: 'auth', token })); type('ready').then((r) => resolve({ ws, next, type, ready: r, send: (o) => ws.send(JSON.stringify(o)) }), reject); });
    ws.on('error', reject);
  });
}

test('signup, 2FA, admin flag, wrong code rejected', async () => {
  const a = await makeUser('alice');
  assert.equal(a.user.isAdmin, true);
  await makeUser('bob');
  assert.equal(accounts.bob.user.isAdmin, false);
  const bad = await api('POST', '/api/auth/login', { email: 'bob@example.com', password: 'correct horse battery', code: '000000', client: 'device' });
  assert.equal(bad.status, 401);
  const noCode = await api('POST', '/api/auth/login', { email: 'bob@example.com', password: 'correct horse battery' });
  assert.equal(noCode.body.needCode, true);
  const wrongPw = await api('POST', '/api/auth/login', { email: 'bob@example.com', password: 'nope nope nope' });
  assert.equal(wrongPw.status, 401);
});

test('contacts must be mutual before beeping', async () => {
  const { alice, bob } = accounts;
  const A = await connect(alice.token);
  A.send({ type: 'beep', to: bob.id });
  assert.equal((await A.type('beep_result')).status, 'not_contact');
  await api('POST', '/api/contacts', { handle: 'bob' }, alice.token);
  const reqs = await api('GET', '/api/contacts', null, bob.token);
  assert.equal(reqs.body.requests[0].handle, 'alice');
  await api('POST', '/api/contacts', { handle: 'alice' }, bob.token);
  const list = await api('GET', '/api/contacts', null, alice.token);
  assert.equal(list.body.contacts[0].mutual, true);
  A.ws.close();
});

test('push without permission beeps; accept opens live channel; audio relays', async () => {
  const { alice, bob } = accounts;
  const A = await connect(alice.token);
  const B = await connect(bob.token);
  A.send({ type: 'talk_start', to: bob.id });
  assert.equal((await A.type('talk_denied')).reason, 'beeped');
  assert.equal((await B.type('beep')).from, alice.id);
  B.send({ type: 'beep_response', to: alice.id, action: 'accept' });
  assert.equal((await A.type('beep_answer')).action, 'accept');
  A.send({ type: 'talk_start', to: bob.id });
  assert.equal((await A.type('talk_granted')).mode, 'live');
  assert.equal((await B.type('talk_start')).from, alice.id);
  A.ws.send(Buffer.concat([Buffer.from([1]), Buffer.alloc(320, 0x7f)]));
  const audio = await B.type('audio');
  assert.equal(audio.from, alice.id); assert.equal(audio.bytes, 320);
  A.send({ type: 'talk_end' });
  await B.type('talk_end');
  A.ws.close(); B.ws.close();
});

test('allow direct: push talks straight through', async () => {
  const { alice, bob } = accounts;
  // Bob lets Alice talk direct. Reset channel by using a new pair direction check.
  await api('PATCH', `/api/contacts/${alice.id}`, { allowDirect: true }, bob.token);
  const l = await api('GET', '/api/contacts', null, alice.token);
  assert.equal(l.body.contacts[0].canTalkDirect, true);
  const A = await connect(alice.token);
  const B = await connect(bob.token);
  A.send({ type: 'talk_start', to: bob.id });
  assert.equal((await A.type('talk_granted')).mode, 'live');
  A.send({ type: 'talk_end' });
  A.ws.close(); B.ws.close();
});

test('voicemail to offline user is held in memory and delivered on connect', async () => {
  const { alice, bob } = accounts;
  const A = await connect(alice.token);
  await new Promise((r) => setTimeout(r, 50));
  A.send({ type: 'talk_start', to: bob.id, mode: 'message' });
  assert.equal((await A.type('talk_granted')).mode, 'message');
  for (let i = 0; i < 20; i++) A.ws.send(Buffer.concat([Buffer.from([1]), Buffer.alloc(640, 0x55)]));
  A.send({ type: 'talk_end' });
  assert.equal((await A.type('talk_done')).status, 'queued');
  A.send({ type: 'text', to: bob.id, body: 'call me' });
  assert.equal((await A.type('text_result')).status, 'queued');
  assert.equal(app.store.stats().inMemory, 2);
  const B = await connect(bob.token);
  const vm = await B.type('voice_message');
  assert.equal(Buffer.from(vm.data, 'base64').length, 12800);
  const tm = await B.type('text_message');
  assert.equal(tm.body, 'call me');
  B.send({ type: 'ack', id: vm.id }); B.send({ type: 'ack', id: tm.id });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.store.stats().inMemory, 0);
  assert.equal(app.store.stats().onDisk, 0, 'nothing written to disk');
  A.ws.close(); B.ws.close();
});

test('retention none: offline messages refused; blocked caller sees offline', async () => {
  const { alice, bob } = accounts;
  const r = await api('PUT', '/api/admin/settings', { retention_mode: 'none' }, alice.token);
  assert.equal(r.body.settings.retention_mode, 'none');
  assert.equal((await api('PUT', '/api/admin/settings', { retention_mode: 'disk' }, bob.token)).status, 403);
  const A = await connect(alice.token);
  A.send({ type: 'talk_start', to: bob.id, mode: 'message' });
  assert.equal((await A.type('talk_denied')).reason, 'offline');
  await api('PATCH', `/api/contacts/${alice.id}`, { blocked: true }, bob.token);
  A.send({ type: 'beep', to: bob.id });
  assert.equal((await A.type('beep_result')).status, 'offline');
  A.ws.close();
});

test('revoking a device session kicks its socket', async () => {
  const { bob } = accounts;
  const B = await connect(bob.token);
  const closed = new Promise((r) => B.ws.on('close', (code) => r(code)));
  const sessions = await api('GET', '/api/sessions', null, bob.token);
  const cur = sessions.body.find((s) => s.current);
  await api('DELETE', `/api/sessions/${cur.id}`, null, bob.token);
  assert.equal(await closed, 4001);
  assert.equal((await api('GET', '/api/me', null, bob.token)).status, 401);
});

test('static portal + security headers', async () => {
  const r = await fetch(base + '/');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  const t = await fetch(base + '/../src/index.js');
  assert.notEqual(t.status, 200);
});

test('config reports server and protocol version (docs/COMPATIBILITY.md)', async () => {
  const r = await api('GET', '/api/config');
  const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(r.body.version, pkg.version);
  assert.equal(r.body.protocol, 1);
});

test('config tells the Privacy page what the server keeps, and leaks no secrets', async () => {
  const r = await api('GET', '/api/config');
  assert.ok(['none', 'memory', 'disk'].includes(r.body.retention.mode));
  assert.equal(typeof r.body.retention.days, 'number');
  assert.deepEqual(Object.keys(r.body.legal).sort(), ['contact', 'operator', 'privacyUrl', 'termsUrl']);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes('x'.repeat(40)) && !text.includes('alice@example.com'), 'no app secret or admin email');
});

test('browser websocket signs in with its session cookie, only from our own origin', async () => {
  const u = await makeUser('webby');
  // Web login (cookie). The signup code used this time step, so use the next one (allowed window).
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'webby@example.com', password: 'correct horse battery', code: hotp(u.secret, currentStep() + 1) }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const wsUrl = base.replace('http', 'ws') + '/ws';

  const ready = await new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl, { headers: { cookie, origin: base } });
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'ready') { ws.close(); res(m); } });
    ws.on('error', rej);
  });
  assert.equal(ready.handle, 'webby');

  // Another site's page riding the cookie is refused before the upgrade.
  const status = await new Promise((res) => {
    const ws = new WebSocket(wsUrl, { headers: { cookie, origin: 'https://evil.example' } });
    ws.on('unexpected-response', (_req, resp) => res(resp.statusCode));
    ws.on('open', () => res('opened'));
    ws.on('error', () => {});
  });
  assert.equal(status, 403);

  // A stale cookie gets auth_failed + 4001 so the page can send the user to sign in.
  const closed = await new Promise((res) => {
    const ws = new WebSocket(wsUrl, { headers: { cookie: cookie.replace(/=.*/, '=stale'), origin: base } });
    ws.on('close', (code) => res(code));
    ws.on('error', () => {});
  });
  assert.equal(closed, 4001);

  const pp = (await fetch(base + '/')).headers.get('permissions-policy');
  assert.match(pp, /microphone=\(self\)/);
});
