// OpenPTT web portal. No framework, no external scripts. All user data is inserted with textContent.

import { WebPtt, decodeMulaw } from './ptt.js';
import { privacyPage, termsPage } from './legal.js';

const $view = document.getElementById('view');
let config = { name: 'OpenPTT', registrationOpen: true };

// Show whether this connection is encrypted in transit (HTTPS). Not end-to-end: the server relays the audio.
{
  const enc = document.getElementById('enc');
  if (location.protocol !== 'https:') { enc.textContent = '\u{1F513} Not encrypted'; enc.classList.add('off'); enc.title = 'Plain http: use https for real use.'; }
  enc.hidden = false;
}
let me = null;

// ---------- helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // CSSOM: allowed by our CSP, unlike a style="" attribute
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

async function api(method, path, body) {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.message || data.error || `Error ${r.status}`); e.status = r.status; throw e; }
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3000);
}

function field(label, attrs) {
  const id = 'f-' + Math.random().toString(36).slice(2);
  return h('div', {}, h('label', { for: id }, label), h('input', { id, ...attrs }));
}

function form(onSubmit, ...children) {
  const err = h('div', { class: 'error' });
  const f = h('form', { class: 'stack', novalidate: true }, ...children, err);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    const btn = f.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f)), f); }
    catch (e) { err.textContent = e.message; }
    finally { if (btn) btn.disabled = false; }
  });
  return f;
}

const initials = (s) => (s || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const fmtDate = (ms) => new Date(ms).toLocaleString();
const render = (...nodes) => { $view.replaceChildren(...nodes.filter(Boolean)); window.scrollTo(0, 0); };

// ---------- routing ----------
const routes = { privacy: viewPrivacy, terms: viewTerms, app: viewGetApp, login: viewLogin, signup: viewSignup, talk: viewTalk, contacts: viewContacts, account: viewAccount, devices: viewDevices, admin: viewAdmin };

async function route() {
  const name = (location.hash.replace(/^#\/?/, '') || (me ? 'talk' : 'login')).split('?')[0];
  const needsAuth = !['login', 'signup', 'app', 'privacy', 'terms'].includes(name);
  if (needsAuth && !me) return go('login');
  if (['login', 'signup'].includes(name) && me) return go('talk');
  if (me) startPtt();
  document.getElementById('nav').hidden = !me;
  document.getElementById('nav-admin').hidden = !me?.isAdmin;
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.dataset.tab === name);
  await (routes[name] ?? viewTalk)();
}
const go = (name) => { if (location.hash !== `#/${name}`) location.hash = `#/${name}`; else route(); };

// ---------- branding ----------
const ICONS = {
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  voicemail: '<circle cx="6.5" cy="12" r="3.5"/><circle cx="17.5" cy="12" r="3.5"/><path d="M6.5 15.5h11"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01"/>',
};
const icon = (name) => { const s = h('span', { class: 'ic', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`; return s; };
function hero() {
  const feat = (ic, title, text) => h('div', { class: 'feat' }, icon(ic), h('div', {}, h('b', {}, title), h('span', {}, text)));
  return h('section', { class: 'hero' },
    h('div', { class: 'hero-top' }, h('img', { src: '/icon.svg', alt: '', width: 72, height: 72 }),
      h('div', {}, h('h1', { class: 'hero-title' }, 'Push. Beep. ', h('em', {}, 'Talk.')), h('p', { class: 'hero-sub' }, `${config.name} is push-to-talk for your people, on a server you control.`))),
    h('div', { class: 'feats' },
      feat('bell', 'Beep first', 'They choose to talk, take a voicemail, or ignore.'),
      feat('mic', 'Direct talk', 'Trusted contacts hear you the moment you press.'),
      feat('voicemail', 'Voicemail & text', 'Leave a message when they can\u2019t talk.'),
      feat('lock', 'Encrypted', 'TLS all the way, plus 2FA on every account.'),
      config.retention?.mode === 'disk'
        ? feat('trash', 'No recordings', `Live audio isn\u2019t recorded. Messages are kept ${config.retention.days} days here.`)
        : feat('trash', 'Nothing kept', 'Live audio isn\u2019t recorded, and messages aren\u2019t saved to disk.'),
      feat('server', 'Self-hosted', 'Free and open source. No ads, no tracking.')));
}
function renderFooter() {
  const l = config.legal ?? {};
  const link = (label, hash, ext) => ext ? h('a', { href: ext, target: '_blank', rel: 'noopener' }, label) : h('a', { href: hash }, label);
  document.getElementById('foot').replaceChildren(
    h('div', { class: 'foot-links' },
      link('Privacy', '#/privacy', l.privacyUrl), link('Terms', '#/terms', l.termsUrl), link('Get the app', '#/app'),
      config.sourceUrl ? h('a', { href: config.sourceUrl, target: '_blank', rel: 'noopener' }, 'Source code') : null),
    h('div', { class: 'muted' }, `${config.name}${config.version ? ' ' + config.version : ''} \u00b7 free, open-source software (AGPL-3.0) \u00b7 run by ${l.operator || location.host}`));
}

// ---------- legal (public) ----------
function legalView(kind) {
  const l = config.legal ?? {};
  const ext = kind === 'privacy' ? l.privacyUrl : l.termsUrl;
  const title = kind === 'privacy' ? 'Privacy Policy' : 'Terms of Use';
  if (ext) return render(h('div', { class: 'getapp' }, h('div', { class: 'card' }, h('h1', {}, title), h('p', {}, 'This server\u2019s ', title.toLowerCase(), ' is here: ', h('a', { href: ext, rel: 'noopener' }, ext)))));
  render(h('div', { class: 'getapp' }, kind === 'privacy' ? privacyPage(h, config) : termsPage(h, config)));
}
function viewPrivacy() { legalView('privacy'); }
function viewTerms() { legalView('terms'); }

// ---------- get the app (public) ----------
function viewGetApp() {
  const ua = navigator.userAgent;
  const isAndroid = /Android/.test(ua);
  const isIOS = !isAndroid && (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const server = location.origin;
  const releases = config.androidUrl;
  const apk = /github\.com\/[^/]+\/[^/]+\/releases\/latest\/?$/.test(releases) ? releases.replace(/\/$/, '') + '/download/openptt.apk' : releases;
  const ol = (...items) => h('ol', { class: 'howto' }, items.map((i) => h('li', {}, ...[].concat(i))));
  const copyBtn = h('button', { class: 'ghost small', type: 'button' }, 'Copy');
  copyBtn.addEventListener('click', async () => { try { await navigator.clipboard.writeText(server); toast('Server address copied'); } catch { toast(server); } });
  const serverRow = h('p', { class: 'server-row' }, 'Server address: ', h('code', {}, server), ' ', copyBtn);

  const android = h('section', { class: 'card platform' + (isAndroid ? ' mine' : ''), id: 'android' },
    h('h2', {}, '\u{1F916} Android app', isAndroid ? h('span', { class: 'pill you' }, 'Your device') : null),
    h('p', { class: 'muted' }, 'Full app: beeps and voicemail pop up even when the screen is off, speakerphone by default, and you can use a volume key as the talk button. Android 8.0 or newer.'),
    h('p', {}, h('a', { class: 'btn', href: apk, rel: 'noopener' }, '\u2B07 Download openptt.apk'), ' ', h('a', { class: 'nowrap', href: releases, target: '_blank', rel: 'noopener' }, 'All versions')),
    ol(
      'Tap Download above (or open this page on your phone). Chrome may warn that the file could be harmful: tap Download anyway.',
      'Open the downloaded file. If Android asks, allow "Install unknown apps" for your browser, then go back and tap Install.',
      ['Open OpenPTT. Server: ', h('b', {}, server), ', then your email, password and 6-digit 2FA code.'],
      'Allow the microphone and notifications when asked.',
      'Updates install over the top: download the new APK and tap Install. Your contacts stay on the server.'),
    serverRow);

  const iphone = h('section', { class: 'card platform' + (isIOS ? ' mine' : ''), id: 'iphone' },
    h('h2', {}, '\u{1F34E} iPhone and iPad', isIOS ? h('span', { class: 'pill you' }, 'Your device') : null),
    standalone && isIOS ? h('p', { class: 'ok-note' }, '\u2705 You\u2019re already using OpenPTT from your Home Screen.') : null,
    h('p', { class: 'muted' }, 'There\u2019s no App Store app yet, but this website works as one. Add it to your Home Screen and it opens full-screen with its own icon, like any other app.'),
    ol(
      ['Open ', h('b', {}, server), ' in ', h('b', {}, 'Safari'), ' (on iOS 16.4+ Chrome and Edge work too).'],
      ['Tap the ', h('b', {}, 'Share'), ' button (the square with an arrow pointing up). On iPhone it\u2019s at the bottom; on iPad, top right.'],
      ['Scroll down and tap ', h('b', {}, 'Add to Home Screen'), '. If you don\u2019t see it, tap Edit Actions to add it.'],
      ['Keep the name ', h('b', {}, 'OpenPTT'), ', turn on ', h('b', {}, 'Open as Web App'), ' if it\u2019s shown, and tap ', h('b', {}, 'Add'), '.'],
      'Open OpenPTT from the new icon and sign in with your email, password and 2FA code.',
      ['Go to ', h('b', {}, 'Talk'), ' and allow the microphone when asked. Hold the big button to talk.']),
    h('div', { class: 'note' },
      h('b', {}, 'Good to know on iPhone'),
      h('ul', {},
        h('li', {}, 'OpenPTT on iPhone only receives beeps and talk while it\u2019s open on screen. If you switch apps or lock the phone, it goes offline until you open it again, so contacts can leave you voicemail instead.'),
        h('li', {}, 'If you can\u2019t hear talk, check the silent switch (or Action button) and turn the volume up.'),
        h('li', {}, 'iOS may ask for the microphone again after the app has been closed for a while.'))));

  render(h('div', { class: 'getapp' },
    h('h1', {}, 'Get the app'),
    h('p', { class: 'sub' }, `Push-to-talk with ${config.name} on your phone. Everything travels encrypted to this server.`),
    ...(isIOS ? [iphone, android] : [android, iphone]),
    h('section', { class: 'card' },
      h('h2', {}, '\u{1F4BB} Computer'),
      h('p', { class: 'muted' }, 'No install needed: sign in on this website and use the Talk tab. Hold the button or the Space bar to talk.')),
    me ? null : h('p', { class: 'muted' }, h('a', { href: '#/login' }, 'Sign in'), config.registrationOpen ? [' or ', h('a', { href: '#/signup' }, 'create an account')] : null)));
}

// ---------- auth views ----------
function viewLogin() {
  let step = 1;
  const codeField = field('6-digit code from your authenticator (or a recovery code)', { name: 'code', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 11 });
  codeField.hidden = true;
  const f = form(async (v) => {
    const res = await api('POST', '/api/auth/login', { email: v.email, password: v.password, code: step === 2 ? v.code : undefined, client: 'web' });
    if (res.needCode) { step = 2; codeField.hidden = false; codeField.querySelector('input').focus(); return; }
    me = res.user; go('talk');
  },
  field('Email', { name: 'email', type: 'email', autocomplete: 'username', required: true }),
  field('Password', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
  codeField,
  h('button', { type: 'submit' }, 'Sign in'));
  render(h('div', { class: 'landing' }, hero(), h('div', { class: 'auth' },
    h('h1', {}, 'Sign in'),
    h('p', { class: 'sub' }, `Manage your ${config.name} contacts, devices and account.`),
    h('div', { class: 'card' }, f),
    config.registrationOpen ? h('p', { class: 'muted' }, 'New here? ', h('a', { href: '#/signup' }, 'Create an account')) : h('p', { class: 'muted' }, 'Sign-ups are closed on this server.'),
    h('p', { class: 'muted' }, '\u{1F4F1} ', h('a', { href: '#/app' }, 'Get the app for Android or iPhone')))));
}

function viewSignup() {
  const steps = (n) => h('div', { class: 'steps' }, [1, 2, 3].map((i) => h('span', { class: i <= n ? 'done' : '' })));
  const wrap = h('div', { class: 'auth' });
  render(wrap);

  const step1 = () => wrap.replaceChildren(
    h('h1', {}, 'Create your account'),
    h('p', { class: 'sub' }, 'Email and password, then two-factor authentication. No Google, no tracking.'),
    h('div', { class: 'card' }, steps(1), form(async (v) => {
      if (v.password !== v.password2) throw new Error('Passwords do not match.');
      const res = await api('POST', '/api/auth/signup', v);
      step2(res);
    },
    field('Email', { name: 'email', type: 'email', autocomplete: 'email', required: true }),
    field('Display name (what contacts see)', { name: 'displayName', required: true, maxlength: 50 }),
    field('Handle (people add you with this, e.g. @jam)', { name: 'handle', required: true, pattern: '[a-z0-9_]{3,20}', maxlength: 20, autocapitalize: 'none' }),
    field('Password (10+ characters)', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }),
    field('Confirm password', { name: 'password2', type: 'password', autocomplete: 'new-password', required: true }),
    h('label', { class: 'agree' }, h('input', { type: 'checkbox', name: 'agree', required: true }),
      h('span', {}, 'I agree to the ', h('a', { href: '#/terms', target: '_blank' }, 'Terms of Use'), ' and ', h('a', { href: '#/privacy', target: '_blank' }, 'Privacy Policy'), '.')),
    h('button', { type: 'submit' }, 'Continue'))),
    h('p', { class: 'muted' }, 'Already have an account? ', h('a', { href: '#/login' }, 'Sign in')));

  const step2 = (setup) => wrap.replaceChildren(
    h('h1', {}, 'Set up two-factor'),
    h('p', { class: 'sub' }, 'Scan this with an authenticator app (Aegis, 2FAS, Google Authenticator, 1Password…), then enter the 6-digit code.'),
    h('div', { class: 'card stack' }, steps(2),
      h('img', { class: 'qr', src: setup.qr, alt: 'QR code for your authenticator app' }),
      h('details', {}, h('summary', { class: 'muted' }, "Can't scan? Enter this key manually"), h('div', { class: 'secret' }, setup.totpSecret)),
      form(async (v) => {
        const res = await api('POST', '/api/auth/signup/confirm', { setupToken: setup.setupToken, code: v.code });
        step3(res.recoveryCodes);
      },
      field('6-digit code', { name: 'code', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, required: true }),
      h('button', { type: 'submit' }, 'Verify'))));

  const step3 = (codes) => wrap.replaceChildren(
    h('h1', {}, 'Save your recovery codes'),
    h('p', { class: 'sub' }, 'If you lose your phone, each code signs you in once. Store them somewhere safe. They will not be shown again.'),
    h('div', { class: 'card stack' }, steps(3),
      h('div', { class: 'codes' }, codes.map((c) => h('span', {}, c))),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', type: 'button', onclick: () => { navigator.clipboard.writeText(codes.join('\n')); toast('Copied'); } }, 'Copy'),
        h('button', { type: 'button', onclick: async () => { me = await api('GET', '/api/me'); go('talk'); } }, "I've saved them"))));

  step1();
}

// ---------- contacts ----------
async function viewContacts() {
  const data = await api('GET', '/api/contacts');
  const add = form(async (v, f) => {
    await api('POST', '/api/contacts', { handle: v.handle });
    toast('Contact request sent'); f.reset(); viewContacts();
  }, h('div', { class: 'row' },
    h('div', { class: 'grow' }, field('Add someone by their handle', { name: 'handle', placeholder: '@handle', required: true, autocapitalize: 'none' })),
    h('button', { type: 'submit', style: 'align-self:flex-end' }, 'Add')));

  const requests = data.requests.length ? h('div', { class: 'card' },
    h('h2', {}, `Requests (${data.requests.length})`),
    h('ul', { class: 'list' }, data.requests.map((r) => h('li', { class: 'row' },
      h('div', { class: 'avatar' }, initials(r.displayName)),
      h('div', { class: 'grow' }, h('div', { class: 'name' }, r.displayName), h('div', { class: 'muted' }, `@${r.handle} wants to add you`)),
      h('button', { class: 'small', onclick: async () => { await api('POST', '/api/contacts', { handle: r.handle }); viewContacts(); } }, 'Accept'),
      h('button', { class: 'small ghost', onclick: async () => { await api('DELETE', `/api/contacts/requests/${r.id}`); viewContacts(); } }, 'Ignore'))))) : null;

  const list = data.contacts.length ? h('ul', { class: 'list' }, data.contacts.map(contactRow))
    : h('p', { class: 'muted' }, 'No contacts yet. Add someone by their handle above.');

  render(
    h('h1', {}, 'Contacts'),
    h('p', { class: 'sub' }, `You are @${me.handle}. Share your handle so people can add you.`),
    h('div', { class: 'card' }, add),
    requests,
    h('div', { class: 'card' }, h('h2', {}, 'Address book'),
      h('p', { class: 'muted hero-note' }, 'Direct talk ON: when they press, you hear them right away. OFF: their press just beeps you, and you choose to talk, send them to voicemail, or ignore.'),
      list));
}

function contactRow(c) {
  const patch = async (body) => { await api('PATCH', `/api/contacts/${c.id}`, body); toast('Saved'); };
  const toggle = (label, key, value) => h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked: value, onchange: (e) => patch({ [key]: e.target.checked }) }), label);
  const status = !c.mutual ? h('span', { class: 'pill warn' }, 'Waiting for them to add you back')
    : c.blocked ? h('span', { class: 'pill' }, 'Blocked')
    : h('span', { class: c.canTalkDirect ? 'pill ok' : 'pill' }, c.canTalkDirect ? 'You can talk direct to them' : 'Your press beeps them');
  return h('li', { class: 'stack' },
    h('div', { class: 'row' },
      h('span', { class: c.online ? 'dot on' : 'dot', title: c.online ? 'Online' : 'Offline' }),
      h('div', { class: 'avatar' }, initials(c.nickname || c.displayName)),
      h('div', { class: 'grow' }, h('div', { class: 'name' }, c.nickname || c.displayName), h('div', { class: 'muted' }, `@${c.handle}`)),
      status),
    h('div', { class: 'row', style: 'gap:22px;padding-left:62px' },
      toggle('Allow direct talk', 'allowDirect', c.allowDirect),
      toggle('Block', 'blocked', c.blocked),
      h('button', { class: 'small ghost', onclick: async () => {
        const n = prompt('Nickname (leave empty to use their name)', c.nickname); if (n === null) return;
        await patch({ nickname: n }); viewContacts();
      } }, 'Rename'),
      h('button', { class: 'small danger', onclick: async () => {
        if (!confirm(`Remove ${c.displayName} from your contacts?`)) return;
        await api('DELETE', `/api/contacts/${c.id}`); viewContacts();
      } }, 'Remove')));
}

// ---------- account ----------
async function viewAccount() {
  me = await api('GET', '/api/me');
  const profile = form(async (v) => { me = await api('PATCH', '/api/me', { displayName: v.displayName }); toast('Saved'); },
    field('Display name', { name: 'displayName', value: me.displayName, required: true }),
    h('div', { class: 'muted' }, `Email: ${me.email} · Handle: @${me.handle} · Member since ${new Date(me.createdAt).toLocaleDateString()}`),
    h('button', { type: 'submit' }, 'Save'));

  const dnd = h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: me.dnd, onchange: async (e) => {
    me = await api('PATCH', '/api/me', { dnd: e.target.checked }); toast(me.dnd ? 'Do not disturb is on' : 'Do not disturb is off');
  } }), 'Do not disturb: no beeps or live talk; everything goes to voicemail');

  const pw = form(async (v, f) => {
    if (v.newPassword !== v.newPassword2) throw new Error('New passwords do not match.');
    await api('POST', '/api/me/password', v); f.reset(); toast('Password changed. Other devices were signed out.');
  },
  field('Current password', { name: 'currentPassword', type: 'password', autocomplete: 'current-password', required: true }),
  field('New password', { name: 'newPassword', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }),
  field('Confirm new password', { name: 'newPassword2', type: 'password', autocomplete: 'new-password', required: true }),
  h('button', { type: 'submit' }, 'Change password'));

  const codesOut = h('div');
  const rc = form(async (v, f) => {
    const res = await api('POST', '/api/me/recovery-codes', v); f.reset();
    codesOut.replaceChildren(h('p', { class: 'muted' }, 'New codes (old ones no longer work):'), h('div', { class: 'codes' }, res.recoveryCodes.map((c) => h('span', {}, c))));
  }, field('Current 6-digit code', { name: 'code', class: 'code', inputmode: 'numeric', required: true }), h('button', { type: 'submit', class: 'ghost' }, 'Generate new recovery codes'), codesOut);

  const del = form(async (v) => {
    if (!confirm('Delete your account and everything linked to it? This cannot be undone.')) return;
    await api('DELETE', '/api/me', v); me = null; go('login');
  },
  field('Password', { name: 'password', type: 'password', required: true }),
  field('6-digit code', { name: 'code', class: 'code', inputmode: 'numeric', required: true }),
  h('button', { type: 'submit', class: 'danger' }, 'Delete my account'));

  render(h('h1', {}, 'Account'), h('p', { class: 'sub' }, 'Your profile and security.'),
    h('div', { class: 'card' }, h('h2', {}, 'Profile'), profile),
    h('div', { class: 'card' }, h('h2', {}, 'Availability'), dnd),
    h('div', { class: 'card' }, h('h2', {}, 'Get the app'), h('p', { class: 'muted' }, 'Android app, or add this site to your iPhone Home Screen.'), h('a', { href: '#/app' }, 'How to install →')),
    h('div', { class: 'card' }, h('h2', {}, 'Password'), pw),
    h('div', { class: 'card' }, h('h2', {}, 'Recovery codes'), rc),
    h('div', { class: 'card' }, h('h2', {}, 'Delete account'), h('p', { class: 'muted' }, 'Removes your account, contacts and any held messages from this server.'), del));
}

// ---------- devices ----------
async function viewDevices() {
  const sessions = await api('GET', '/api/sessions');
  render(h('h1', {}, 'Devices'), h('p', { class: 'sub' }, 'Everywhere you are signed in. Sign out anything you do not recognise.'),
    h('div', { class: 'card' }, h('ul', { class: 'list' }, sessions.map((s) => h('li', { class: 'row' },
      h('div', { class: 'avatar' }, s.kind === 'device' ? '📱' : '🖥'),
      h('div', { class: 'grow' }, h('div', { class: 'name' }, s.label || s.kind, s.current ? h('span', { class: 'pill ok', style: 'margin-left:8px' }, 'This browser') : null),
        h('div', { class: 'muted' }, `Last active ${fmtDate(s.lastSeen)} · signed in ${fmtDate(s.createdAt)}`)),
      s.current ? null : h('button', { class: 'small danger', onclick: async () => { await api('DELETE', `/api/sessions/${s.id}`); viewDevices(); } }, 'Sign out'))))));
}

// ---------- admin ----------
async function viewAdmin() {
  const [ov, users] = await Promise.all([api('GET', '/api/admin/overview'), api('GET', '/api/admin/users')]);
  const s = ov.settings;
  const settings = form(async (v) => {
    await api('PUT', '/api/admin/settings', { registration_open: v.registration_open === 'on', retention_mode: v.retention_mode, memory_ttl_hours: v.memory_ttl_hours, retention_days: v.retention_days });
    toast('Settings saved'); viewAdmin();
  },
  h('label', { class: 'switch' }, h('input', { type: 'checkbox', name: 'registration_open', checked: s.registration_open === '1' }), 'Allow new sign-ups'),
  h('div', {}, h('label', { for: 'ret' }, 'Message retention'),
    h('select', { id: 'ret', name: 'retention_mode' },
      h('option', { value: 'none', selected: s.retention_mode === 'none' }, 'Off: live relay only, nothing kept (offline voicemail disabled)'),
      h('option', { value: 'memory', selected: s.retention_mode === 'memory' }, 'RAM only: hold for offline people until delivered (lost on restart)'),
      h('option', { value: 'disk', selected: s.retention_mode === 'disk' }, 'Retention on: save messages to disk for N days'))),
  h('div', { class: 'row' },
    h('div', { class: 'grow' }, field('RAM hold time (hours)', { name: 'memory_ttl_hours', type: 'number', min: 1, max: 168, value: s.memory_ttl_hours })),
    h('div', { class: 'grow' }, field('Disk retention (days)', { name: 'retention_days', type: 'number', min: 1, max: 365, value: s.retention_days }))),
  h('p', { class: 'muted' }, 'Live push-to-talk audio is never stored in any mode.'),
  h('div', { class: 'row' }, h('button', { type: 'submit' }, 'Save settings'),
    h('button', { type: 'button', class: 'danger', onclick: async () => { if (confirm('Delete every held message now?')) { await api('POST', '/api/admin/purge-messages', {}); toast('Purged'); viewAdmin(); } } }, 'Purge all messages')));

  const userRow = (u) => h('tr', {},
    h('td', {}, h('span', { class: u.online ? 'dot on' : 'dot' })),
    h('td', {}, h('div', { class: 'name' }, u.displayName), h('div', { class: 'muted' }, `@${u.handle}`)),
    h('td', {}, u.email),
    h('td', {}, u.isAdmin ? h('span', { class: 'pill ok' }, 'admin') : null, ' ', u.disabled ? h('span', { class: 'pill warn' }, 'disabled') : null),
    h('td', { class: 'row' },
      h('button', { class: 'small ghost', onclick: async () => { await api('PATCH', `/api/admin/users/${u.id}`, { disabled: !u.disabled }); viewAdmin(); } }, u.disabled ? 'Enable' : 'Disable'),
      h('button', { class: 'small ghost', onclick: async () => { await api('PATCH', `/api/admin/users/${u.id}`, { isAdmin: !u.isAdmin }); viewAdmin(); } }, u.isAdmin ? 'Remove admin' : 'Make admin'),
      h('button', { class: 'small ghost', onclick: async () => {
        if (!confirm(`Reset ${u.email}'s password? They will need their 2FA code to sign in.`)) return;
        const r = await api('PATCH', `/api/admin/users/${u.id}`, { resetPassword: true });
        prompt('Temporary password (give it to them privately):', r.tempPassword);
      } }, 'Reset password'),
      h('button', { class: 'small danger', onclick: async () => { if (confirm(`Delete ${u.email}?`)) { await api('DELETE', `/api/admin/users/${u.id}`); viewAdmin(); } } }, 'Delete')));

  render(h('h1', {}, 'Admin'), h('p', { class: 'sub' }, 'Server settings and users.'),
    h('div', { class: 'row', style: 'margin-bottom:20px' },
      h('div', { class: 'stat' }, h('b', {}, ov.stats.users), h('span', { class: 'muted' }, 'users')),
      h('div', { class: 'stat' }, h('b', {}, ov.stats.online), h('span', { class: 'muted' }, 'online now')),
      h('div', { class: 'stat' }, h('b', {}, ov.stats.messages.inMemory + ov.stats.messages.onDisk), h('span', { class: 'muted' }, `held messages (${ov.stats.messages.onDisk} on disk)`))),
    h('div', { class: 'card' }, h('h2', {}, 'Privacy & sign-ups'), settings),
    h('div', { class: 'card', style: 'overflow-x:auto' }, h('h2', {}, 'Users'),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}), h('th', {}, 'Name'), h('th', {}, 'Email'), h('th', {}, 'Role'), h('th', {}, ''))),
        h('tbody', {}, users.map(userRow)))));
}

// ---------- talk (push-to-talk and messages in the browser) ----------
// Conversations live in this tab's memory only: nothing is written to the browser or the server.
let ptt = null;
const T = { status: 'offline', ping: null, contacts: [], selected: null, talk: { state: 'idle' }, incoming: new Map(),
  beeps: [], chats: new Map(), showThread: false, els: null };
let localSeq = 0;
const localId = () => `local-${Date.now()}-${localSeq++}`;

function chatOf(id) { if (!T.chats.has(id)) T.chats.set(id, []); return T.chats.get(id); }
function addChat(peer, item) {
  const list = chatOf(peer);
  if (item.id && list.some((x) => x.id === item.id)) return false;
  const visible = T.selected === peer && !document.hidden && T.els?.thread.isConnected && (T.showThread || !narrow());
  list.push({ id: localId(), at: Date.now(), read: item.mine || visible || !!item.event, ...item });
  if (list.length > 500) list.splice(0, list.length - 500);
  return true;
}
const narrow = () => matchMedia('(max-width: 760px)').matches;
const sendResult = (status, to) => ({
  delivered: ['delivered', null], queued: ['saved', `Saved until ${nameOf(to)} is online`],
  offline: ['failed', `${nameOf(to)} is offline`], not_contact: ['failed', `${nameOf(to)} hasn't added you back`],
}[status] ?? ['failed', null]);

function startPtt() {
  if (ptt) return;
  ptt = new WebPtt({
    state: (s) => {
      T.status = s;
      if (s === 'signedout') { stopPtt(); me = null; go('login'); return; }
      if (s !== 'online') T.ping = null;
      paintTalk();
    },
    ready: () => loadTalkContacts(),
    presence: () => paintTalk(),
    contacts: () => loadTalkContacts(),
    ping: (ms) => { T.ping = ms; paintStatus(); },
    talk: (t) => { T.talk = t; paintTalk(); },
    incoming: ({ from, talking }) => {
      if (talking) T.incoming.set(from, Date.now());
      else if (T.incoming.has(from)) { addChat(from, { mine: false, event: 'talk', seconds: Math.max(1, Math.round((Date.now() - T.incoming.get(from)) / 1000)) }); T.incoming.delete(from); }
      paintTalk();
    },
    talked: ({ to, seconds }) => { addChat(to, { mine: true, event: 'talk', seconds }); paintTalk(); },
    sent: ({ to, status, audio }) => { const [st, note] = sendResult(status, to); addChat(to, { mine: true, audio, status: st, note }); paintTalk(); },
    textResult: (m) => {
      const item = chatOf(m.to).find((x) => x.mine && x.text != null && x.status === 'sending');
      if (item) [item.status, item.note] = sendResult(m.status, m.to);
      paintTalk();
    },
    beep: (from) => {
      if (!T.beeps.includes(from)) T.beeps.push(from);
      addChat(from, { mine: false, event: 'beep' });
      notify(`${nameOf(from)} is beeping you`, 'Open OpenPTT to talk, send to voicemail or ignore.');
      paintTalk();
    },
    beepGone: (from) => { T.beeps = T.beeps.filter((b) => b !== from); paintTalk(); },
    beepAnswer: ({ from, action }) => toast({ accept: `${nameOf(from)} accepted. Hold to talk.`,
      voicemail: `${nameOf(from)} asked for a voice message. Hold the mic next to the message box.`, decline: `${nameOf(from)} can't talk right now.` }[action] ?? ''),
    message: (item) => {
      if (!addChat(item.from, { id: item.id, mine: false, at: item.at, text: item.kind === 'text' ? item.body : null, audio: item.kind === 'voice' ? item.audio : null })) return;
      notify(item.kind === 'voice' ? `Voice message from ${nameOf(item.from)}` : `${nameOf(item.from)}: ${item.body}`, '');
      paintTalk();
    },
    notice: (text) => text && toast(text),
  });
  ptt.connect();
}

function stopPtt() { ptt?.close(); ptt = null; T.status = 'offline'; T.chats.clear(); T.beeps = []; T.incoming.clear(); }

async function loadTalkContacts() {
  const data = await api('GET', '/api/contacts').catch(() => null);
  if (!data) return;
  T.contacts = data.contacts.filter((c) => c.mutual && !c.blocked);
  if (!T.contacts.some((c) => c.id === T.selected)) T.selected = T.contacts[0]?.id ?? null;
  paintTalk();
}

const nameOf = (id) => { const c = T.contacts.find((x) => x.id === id); return c ? (c.nickname || c.displayName) : 'Someone'; };

function notify(title, body) {
  document.title = `🔔 ${config.name}`;
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/icon.svg' });
}
window.addEventListener('focus', () => { document.title = config.name; if (T.els?.thread.isConnected) paintTalk(); });

const holdBtn = (label, cls, message, title) => {
  const b = h('button', { class: cls, type: 'button', title: title || '' }, label);
  const down = (e) => { e.preventDefault(); if (T.selected) ptt.press(T.selected, message); };
  const up = () => ptt.release();
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); down(e); });
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
};

async function viewTalk() {
  startPtt();
  const input = h('textarea', { class: 'composer-input', rows: 1, placeholder: 'Message', maxlength: 2000, 'aria-label': 'Message' });
  const send = () => {
    const body = input.value.trim(); if (!body || !T.selected) return;
    const ok = ptt.text(T.selected, body);
    addChat(T.selected, { mine: true, text: body, status: ok ? 'sending' : 'failed', note: ok ? null : 'Not connected' });
    input.value = ''; autosize(); paintTalk(); input.focus();
  };
  const autosize = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; sendBtn.hidden = !input.value.trim(); micBtn.hidden = !sendBtn.hidden; };
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  const sendBtn = h('button', { class: 'round send', type: 'button', title: 'Send', hidden: true, onclick: send }, '\u2191');
  const micBtn = holdBtn(h('span', { class: 'mic-ic' }), 'round mic', true, 'Hold to record a voice message');
  micBtn.querySelector('.mic-ic').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';

  const els = {
    status: h('div', { class: 'row talk-status' }),
    sound: h('div', { class: 'sound-bar' },
      h('div', { class: 'grow' }, h('b', {}, 'Turn on sound and mic'), h('div', { class: 'muted' }, 'Browsers need one click first.')),
      h('button', { type: 'button', class: 'small', onclick: async () => {
        await ptt.unlock(); await ptt.ensureMic();
        if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
        paintTalk();
      } }, 'Turn on')),
    beeps: h('div'),
    list: h('ul', { class: 'convos' }),
    head: h('div', { class: 'thread-head' }),
    thread: h('div', { class: 'thread' }),
    pttText: h('span', {}),
    big: holdBtn('', 'ptt-bar', false),
    recording: h('div', { class: 'rec-note', hidden: true }),
    composer: h('div', { class: 'composer' }, micBtn, input, sendBtn),
    input,
  };
  els.big.append(els.pttText);
  T.els = els;
  render(h('div', { class: T.showThread ? 'chat-app show-thread' : 'chat-app' },
    h('aside', { class: 'chat-side' },
      h('div', { class: 'side-head' }, h('h1', {}, 'Messages'), els.status),
      els.sound, els.beeps, els.list,
      h('p', { class: 'muted side-note' }, 'Chats stay in this tab only and disappear when you close it. Nothing is saved.')),
    h('section', { class: 'chat-main' }, els.head, els.thread,
      h('div', { class: 'ptt-wrap' }, els.big, h('span', { class: 'muted space-hint' }, 'or hold Space')),
      els.recording, els.composer)));
  fitChat();
  if (ptt.ws?.readyState === 1) loadTalkContacts();
  paintTalk();
}

/** On phones the chat fills exactly the space under the header, so the message box stays on screen. */
function fitChat() {
  const app = document.querySelector('.chat-app'); if (!app) return;
  if (!narrow()) { app.style.height = ''; return; }
  const top = app.getBoundingClientRect().top + window.scrollY;
  app.style.height = `${Math.max(360, (window.visualViewport?.height ?? innerHeight) - top)}px`;
}
window.addEventListener('resize', fitChat);
window.visualViewport?.addEventListener('resize', fitChat);

function paintStatus() {
  const e = T.els; if (!e?.status.isConnected) return;
  const label = { online: `Online as @${me?.handle}`, connecting: 'Connecting…', offline: 'Offline. Reconnecting…' }[T.status] ?? '';
  const pingCls = T.ping == null ? 'pill' : T.ping < 150 ? 'pill ok' : T.ping < 400 ? 'pill warn' : 'pill bad';
  e.status.replaceChildren(h('span', { class: T.status === 'online' ? 'dot on' : 'dot' }), h('span', {}, label),
    T.ping != null ? h('span', { class: pingCls, title: 'Round trip to the server. Under 150 ms feels instant.' }, `${T.ping} ms`) : null);
}

// ----- chat helpers -----
const two = (n) => String(n).padStart(2, '0');
const dur = (s) => `${Math.floor(s / 60)}:${two(s % 60)}`;
const shortTime = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const headerTime = (t) => sameDay(t, Date.now()) ? `Today ${shortTime(t)}` : sameDay(t, Date.now() - 864e5) ? `Yesterday ${shortTime(t)}`
  : new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const listTime = (t) => sameDay(t, Date.now()) ? shortTime(t) : sameDay(t, Date.now() - 864e5) ? 'Yesterday' : new Date(t).toLocaleDateString();
const voiceSecs = (a) => Math.max(1, Math.round(a.length / 16000));
function preview(i) {
  if (i.event === 'beep') return i.mine ? 'You beeped them' : 'Beeped you';
  if (i.event === 'talk') return i.mine ? `You talked · ${dur(i.seconds)}` : `Talked to you · ${dur(i.seconds)}`;
  if (i.audio) return `${i.mine ? 'You: ' : ''}Voice message · ${dur(voiceSecs(i.audio))}`;
  return `${i.mine ? 'You: ' : ''}${i.text}`;
}
function waveform(audio, n = 28) {
  const pcm = decodeMulaw(audio), step = Math.max(1, Math.floor(pcm.length / n)), out = [];
  for (let k = 0; k < n; k++) { let s = 0, c = 0; for (let i = k * step; i < Math.min(pcm.length, (k + 1) * step); i += 4) { s += Math.abs(pcm[i]); c++; } out.push(c ? s / c : 0); }
  const max = Math.max(...out) || 1;
  return out.map((v) => v / max);
}
function openConvo(id) { T.selected = id; T.showThread = true; for (const i of chatOf(id)) i.read = true; document.querySelector('.chat-app')?.classList.add('show-thread'); paintTalk(); T.els?.input.focus({ preventScroll: true }); }

function bubble(i, tail, tight) {
  const cls = `bubble ${i.mine ? 'mine' : 'theirs'}${tail ? ' tail' : ''}${tight ? ' tight' : ''}`;
  if (i.audio) {
    const bars = (i.bars ??= waveform(i.audio));
    return h('div', { class: `brow ${i.mine ? 'end' : ''}` }, h('button', { class: `${cls} voice`, type: 'button', title: 'Play', onclick: async () => { await ptt.unlock(); ptt.playMulaw(i.audio); } },
      h('span', { class: 'play' }, '\u25B6'), h('span', { class: 'wave' }, bars.map((v) => h('i', { style: `height:${Math.round(18 + 82 * v)}%` }))),
      h('span', { class: 'secs' }, dur(voiceSecs(i.audio)))));
  }
  return h('div', { class: `brow ${i.mine ? 'end' : ''}` }, h('div', { class: cls }, i.text));
}

function paintTalk() {
  const e = T.els; if (!e?.list.isConnected) return;
  paintStatus();
  e.sound.hidden = !!ptt?.soundReady && !!ptt?.node;
  e.beeps.replaceChildren(...T.beeps.map((from) => h('div', { class: 'beep-card' },
    h('div', {}, h('b', {}, `🔔 ${nameOf(from)} is beeping you`)),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'small', onclick: () => { ptt.answer(from, 'accept'); T.beeps = T.beeps.filter((b) => b !== from); openConvo(from); } }, 'Talk'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => { ptt.answer(from, 'voicemail'); T.beeps = T.beeps.filter((b) => b !== from); paintTalk(); } }, 'Voicemail'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => { ptt.answer(from, 'decline'); T.beeps = T.beeps.filter((b) => b !== from); paintTalk(); } }, 'Ignore')))));

  // Conversation list, newest first.
  const rows = [...T.contacts].sort((a, b) => (chatOf(b.id).at(-1)?.at ?? 0) - (chatOf(a.id).at(-1)?.at ?? 0));
  e.list.replaceChildren(...(rows.length ? rows.map((c) => {
    const list = chatOf(c.id), last = list.at(-1), unread = list.filter((x) => !x.read).length, online = ptt?.online.has(c.id);
    const name = c.nickname || c.displayName;
    return h('li', { class: `convo${c.id === T.selected ? ' sel' : ''}${unread ? ' unread' : ''}`, onclick: () => openConvo(c.id) },
      h('span', { class: 'udot' }),
      h('div', { class: 'av' }, initials(name), online ? h('span', { class: 'on' }) : null),
      h('div', { class: 'grow' },
        h('div', { class: 'ctop' }, h('b', {}, name), h('span', { class: 'muted' }, last ? listTime(last.at) : '')),
        h('div', { class: 'cprev' }, T.incoming.has(c.id) ? '🔊 Talking…' : last ? preview(last) : online ? 'Online' : 'No messages yet')));
  }) : [h('li', { class: 'muted empty' }, 'No contacts yet. Add people on the Contacts tab; you both need to add each other.')]));

  // Thread.
  const sel = T.contacts.find((c) => c.id === T.selected);
  const t = T.talk, active = t.state === 'talking' && t.to === sel?.id, recording = active && t.mode === 'message';
  if (!sel) {
    e.head.replaceChildren(h('div', { class: 'muted' }, 'Pick a conversation'));
    e.thread.replaceChildren();
  } else {
    const name = sel.nickname || sel.displayName, online = ptt?.online.has(sel.id);
    e.head.replaceChildren(
      h('button', { class: 'link back', type: 'button', onclick: () => { T.showThread = false; document.querySelector('.chat-app')?.classList.remove('show-thread'); } }, '\u2039 Back'),
      h('div', { class: 'who' }, h('div', { class: 'av sm' }, initials(name)),
        h('div', {}, h('b', {}, name), h('div', { class: online ? 'ok-text small' : 'muted small' },
          T.incoming.has(sel.id) ? 'Talking…' : online ? (sel.canTalkDirect ? 'Online · direct talk' : 'Online') : 'Offline'))),
      h('button', { class: 'ghost small', type: 'button', title: `Beep ${name}`, onclick: () => { ptt.beep(sel.id); addChat(sel.id, { mine: true, event: 'beep' }); paintTalk(); } }, '🔔 Beep'));
    const items = chatOf(sel.id);
    for (const i of items) if (!i.read && !document.hidden && (T.showThread || !narrow())) i.read = true;
    const nodes = [];
    if (!items.length) nodes.push(h('div', { class: 'thread-empty' }, h('div', { class: 'av lg' }, initials(name)), h('b', {}, name), h('span', { class: 'muted' }, `@${sel.handle}`),
      h('p', { class: 'muted' }, 'Send a message, hold the mic to record a voice message, or hold the big button to talk.')));
    const lastMine = items.findLastIndex((x) => x.mine && !x.event);
    items.forEach((i, k) => {
      const prev = items[k - 1], next = items[k + 1];
      if (!prev || i.at - prev.at > 15 * 60e3) nodes.push(h('div', { class: 'tstamp' }, headerTime(i.at)));
      if (i.event) {
        const txt = i.event === 'beep' ? (i.mine ? `🔔 You beeped ${name}` : `🔔 ${name} beeped you`) : (i.mine ? `🎙 You talked · ${dur(i.seconds)}` : `🔊 ${name} talked · ${dur(i.seconds)}`);
        nodes.push(h('div', { class: 'evt' }, h('span', {}, `${txt} · ${shortTime(i.at)}`)));
      } else {
        const same = (o) => o && !o.event && o.mine === i.mine && Math.abs(o.at - i.at) < 60e3;
        nodes.push(bubble(i, !same(next), same(prev)));
        if (k === lastMine && i.status) nodes.push(h('div', { class: `status ${i.status === 'failed' ? 'bad' : ''}` },
          { sending: 'Sending…', delivered: 'Delivered', saved: i.note || 'Saved for later', failed: `Not delivered${i.note ? ': ' + i.note : ''}` }[i.status]));
      }
    });
    const atBottom = e.thread.scrollHeight - e.thread.scrollTop - e.thread.clientHeight < 80;
    const changed = e.thread.dataset.peer !== String(sel.id) || e.thread.dataset.n !== String(items.length);
    e.thread.replaceChildren(...nodes);
    if (changed || atBottom) e.thread.scrollTop = e.thread.scrollHeight;
    e.thread.dataset.peer = sel.id; e.thread.dataset.n = items.length;
  }

  e.pttText.textContent = !sel ? 'Pick a contact'
    : recording ? `● Recording for ${nameOf(t.to)}… release to send`
    : active ? `🎙 Talking to ${nameOf(t.to)}… release to stop`
    : t.state === 'requesting' ? 'Connecting…'
    : !ptt?.online.has(sel.id) ? `🎙 ${nameOf(sel.id)} is offline · hold to leave a voice message`
    : sel.canTalkDirect ? `🎙 Hold to talk to ${nameOf(sel.id)}` : `🔔 Press to beep ${nameOf(sel.id)}`;
  e.big.classList.toggle('on', active);
  e.big.disabled = !sel || T.status !== 'online';
  e.composer.classList.toggle('recording', recording);
  e.composer.querySelector('.mic').classList.toggle('on', recording);
  e.input.disabled = !sel;
}

// Hold Space to talk on the Talk page (not while typing).
let spaceDown = false;
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || spaceDown || !T.els?.list.isConnected) return;
  if (e.target.closest?.('input, textarea, select, button')) return;
  e.preventDefault(); spaceDown = true;
  if (T.selected && T.status === 'online') ptt.press(T.selected, false);
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space' && spaceDown) { spaceDown = false; ptt?.release(); } });
window.addEventListener('blur', () => { if (spaceDown) { spaceDown = false; ptt?.release(); } });

// ---------- boot ----------
document.getElementById('logout').addEventListener('click', async () => { await api('POST', '/api/auth/logout', {}).catch(() => {}); stopPtt(); me = null; go('login'); });
window.addEventListener('hashchange', () => route().catch(handleErr));
function handleErr(e) { if (e.status === 401) { stopPtt(); me = null; go('login'); } else toast(e.message); }

(async () => {
  config = await api('GET', '/api/config').catch(() => config);
  document.getElementById('app-name').textContent = config.name;
  document.title = config.name;
  renderFooter();
  me = await api('GET', '/api/me').catch(() => null);
  route().catch(handleErr);
})();
