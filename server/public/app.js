// OpenPTT web portal. No framework, no external scripts. All user data is inserted with textContent.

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
const routes = { login: viewLogin, signup: viewSignup, contacts: viewContacts, account: viewAccount, devices: viewDevices, admin: viewAdmin };

async function route() {
  const name = (location.hash.replace(/^#\/?/, '') || (me ? 'contacts' : 'login')).split('?')[0];
  const needsAuth = !['login', 'signup'].includes(name);
  if (needsAuth && !me) return go('login');
  if (!needsAuth && me) return go('contacts');
  document.getElementById('nav').hidden = !me;
  document.getElementById('nav-admin').hidden = !me?.isAdmin;
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.dataset.tab === name);
  await (routes[name] ?? viewContacts)();
}
const go = (name) => { if (location.hash !== `#/${name}`) location.hash = `#/${name}`; else route(); };

// ---------- auth views ----------
function viewLogin() {
  let step = 1;
  const codeField = field('6-digit code from your authenticator (or a recovery code)', { name: 'code', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 11 });
  codeField.hidden = true;
  const f = form(async (v) => {
    const res = await api('POST', '/api/auth/login', { email: v.email, password: v.password, code: step === 2 ? v.code : undefined, client: 'web' });
    if (res.needCode) { step = 2; codeField.hidden = false; codeField.querySelector('input').focus(); return; }
    me = res.user; go('contacts');
  },
  field('Email', { name: 'email', type: 'email', autocomplete: 'username', required: true }),
  field('Password', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
  codeField,
  h('button', { type: 'submit' }, 'Sign in'));
  render(h('div', { class: 'auth' },
    h('h1', {}, 'Sign in'),
    h('p', { class: 'sub' }, `Manage your ${config.name} contacts, devices and account.`),
    h('div', { class: 'card' }, f),
    config.registrationOpen ? h('p', { class: 'muted' }, 'New here? ', h('a', { href: '#/signup' }, 'Create an account')) : h('p', { class: 'muted' }, 'Sign-ups are closed on this server.')));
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
        h('button', { type: 'button', onclick: async () => { me = await api('GET', '/api/me'); go('contacts'); } }, "I've saved them"))));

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
    h('div', { class: 'card' }, h('h2', {}, 'Get the app'), h('p', { class: 'muted' }, 'Install the Android app and sign in with this email, password and your 2FA code. Server address: ', h('b', {}, location.origin)), h('a', { href: config.androidUrl, target: '_blank', rel: 'noopener' }, 'Download for Android →')),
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

// ---------- boot ----------
document.getElementById('logout').addEventListener('click', async () => { await api('POST', '/api/auth/logout', {}).catch(() => {}); me = null; go('login'); });
window.addEventListener('hashchange', () => route().catch(handleErr));
function handleErr(e) { if (e.status === 401) { me = null; go('login'); } else toast(e.message); }

(async () => {
  config = await api('GET', '/api/config').catch(() => config);
  document.getElementById('app-name').textContent = config.name;
  document.title = config.name;
  me = await api('GET', '/api/me').catch(() => null);
  route().catch(handleErr);
})();
