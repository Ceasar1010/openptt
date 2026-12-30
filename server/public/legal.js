// Default Privacy Policy and Terms of Use pages.
//
// These are a starting point that describes what this software actually does. The person or
// organization running a server is responsible for its policies: they can replace these pages by
// setting PRIVACY_URL / TERMS_URL, and set OPERATOR_NAME / CONTACT_EMAIL so the defaults name them.
// This text is not legal advice.

const EFFECTIVE = '30 December 2026';

function who(cfg) {
  const l = cfg.legal ?? {};
  return l.operator || `the administrator of ${location.host}`;
}

function contactLine(h, cfg) {
  const l = cfg.legal ?? {};
  return l.contact
    ? ['contact ', h('a', { href: `mailto:${l.contact}` }, l.contact), '.']
    : ['contact the administrator of this server.'];
}

function retentionText(cfg) {
  const r = cfg.retention ?? { mode: 'none' };
  if (r.mode === 'disk') return `This server is set to keep voicemail and text messages on disk for up to ${r.days} days, even after they are delivered, so the administrator can keep records.`;
  if (r.mode === 'memory') return `This server holds voicemail and text messages for someone who is offline in memory (RAM) only, until they are delivered or for up to ${r.memoryHours} hours, whichever comes first. They are never written to disk and are lost if the server restarts.`;
  return 'This server does not keep voicemail or text messages at all: they are passed straight to the other person if they are online, and dropped if not.';
}

const sec = (h, title, ...body) => h('section', {}, h('h2', {}, title), ...body);
const p = (h, ...c) => h('p', {}, ...c);
const ul = (h, ...items) => h('ul', {}, items.map((i) => h('li', {}, ...[].concat(i))));

export function privacyPage(h, cfg) {
  const name = cfg.name;
  return h('article', { class: 'legal card' },
    h('h1', {}, 'Privacy Policy'),
    h('p', { class: 'muted' }, `Effective ${EFFECTIVE} · Applies to ${location.host}`),
    sec(h, 'Who runs this server',
      p(h, `This ${name} server is run by `, h('b', {}, who(cfg)), ' (the "operator"). The operator is responsible for this server, its data and this policy.'),
      p(h, `${name} is free, open-source software. Its authors, contributors and code hosts (such as GitHub) do not run this server, cannot see its data, and are not responsible for it.`)),
    sec(h, 'What is stored',
      ul(h,
        'Your email address, display name and handle.',
        'Your password, stored only as a one-way scrypt hash (nobody can read it back).',
        'Your two-factor (2FA) secret, encrypted, and your recovery codes, stored only as hashes.',
        'Your contact list and the settings you choose for each contact (nickname, direct talk, blocked).',
        'Your signed-in sessions: device name, when it was created and last used. No IP address is stored with them.',
        'Server settings chosen by the administrator.')),
    sec(h, 'Voice, voicemail and messages',
      p(h, 'Live push-to-talk audio is relayed from you to the person you are talking to and is not recorded or kept by the server.'),
      p(h, retentionText(cfg))),
    sec(h, 'What is not collected',
      ul(h, 'No advertising, analytics or tracking scripts.', 'No location, and no access to your phone\u2019s address book.', 'Your data is not sold or shared for marketing.')),
    sec(h, 'Temporary and technical data',
      p(h, 'Your IP address is used in memory for a short time to limit repeated sign-in attempts and protect against abuse. It is not saved by the software.'),
      p(h, 'The operator\u2019s network equipment, reverse proxy or hosting provider may keep their own access logs (for example IP address and time of a request). Ask the operator if you want to know what they keep.')),
    sec(h, 'Cookies',
      p(h, 'The website uses one cookie to keep you signed in. It is required for the site to work and is not used for tracking.')),
    sec(h, 'Security',
      p(h, 'Everything travels encrypted between your device and the server (HTTPS / TLS). Accounts are protected with a password and two-factor authentication. The operator can see the data listed above. No system is perfectly secure, so please don\u2019t use this service for information that would cause serious harm if exposed.')),
    sec(h, 'Your choices',
      ul(h,
        ['Delete your account any time from the ', h('a', { href: '#/account' }, 'Account'), ' page. This deletes your profile, contacts, sessions and any stored messages.'],
        ['Sign out other devices from the ', h('a', { href: '#/devices' }, 'Devices'), ' page.'],
        ['For a copy of your data, or other requests, ', ...contactLine(h, cfg)])),
    sec(h, 'Legal requests',
      p(h, 'The operator may disclose stored data if required by law. Because audio is not recorded and messages are kept only as described above, there is usually little to disclose.')),
    sec(h, 'Children',
      p(h, 'This service is not intended for children under 13 (or the minimum age where you live).')),
    sec(h, 'Changes and contact',
      p(h, 'The operator may update this policy; the date above shows the latest version. Questions? ', ...contactLine(h, cfg))),
    h('p', { class: 'muted small-print' }, `This is the default policy that comes with ${name}. It describes how the software works. The operator is responsible for making sure it fits how they run this server and the laws that apply to them.`));
}

export function termsPage(h, cfg) {
  const name = cfg.name;
  return h('article', { class: 'legal card' },
    h('h1', {}, 'Terms of Use'),
    h('p', { class: 'muted' }, `Effective ${EFFECTIVE} · Applies to ${location.host}`),
    sec(h, 'Agreement',
      p(h, `By creating an account or using this ${name} server you agree to these terms and the `, h('a', { href: '#/privacy' }, 'Privacy Policy'), '. If you don\u2019t agree, don\u2019t use it.')),
    sec(h, 'Who provides the service',
      p(h, 'This server is run by ', h('b', {}, who(cfg)), ' (the "operator"), who is solely responsible for it.'),
      p(h, `${name} is open-source software published free of charge. Its authors and contributors, and code hosts such as GitHub, are not parties to these terms, do not operate this server, and are not responsible for how it or the software is used.`)),
    sec(h, 'Acceptable use',
      p(h, 'You agree not to use the service to:'),
      ul(h,
        'Break any law, or help someone else break one.',
        'Harass, threaten, stalk, bully or abuse anyone.',
        'Send spam or unwanted messages, or add people who don\u2019t want to hear from you.',
        'Record or share other people\u2019s voices or messages without the consent the law requires.',
        'Impersonate someone, or share content you don\u2019t have the right to share.',
        'Attack, overload, probe or try to break into the server or other accounts.')),
    sec(h, 'Not for emergencies',
      p(h, h('b', {}, 'Do not rely on this service for emergencies or anything safety-critical.'), ' Messages can be delayed or not delivered, and the service can go down at any time. In an emergency, call your local emergency number (for example 911).')),
    sec(h, 'Your account',
      p(h, 'Keep your password, 2FA device and recovery codes safe. You are responsible for what happens under your account. The operator may suspend or delete accounts that break these terms, or stop the service at any time.')),
    sec(h, 'No warranty',
      p(h, 'The service and the software are provided "as is" and "as available", without warranties of any kind, express or implied, including fitness for a particular purpose, availability, security or that messages will be delivered.')),
    sec(h, 'Limitation of liability',
      p(h, `To the fullest extent the law allows, neither the operator nor the authors, contributors or code hosts of ${name} are liable for any damages or losses arising from using, or being unable to use, the service or the software, including missed or delayed messages, lost data, or misuse by other users.`)),
    sec(h, 'Open-source license',
      p(h, `The ${name} software is licensed separately under the GNU Affero General Public License v3 (AGPL-3.0). `, cfg.sourceUrl ? h('a', { href: cfg.sourceUrl, target: '_blank', rel: 'noopener' }, 'Source code') : null)),
    sec(h, 'Changes and contact',
      p(h, 'The operator may update these terms; continuing to use the service means you accept the new version. Questions? ', ...contactLine(h, cfg))),
    h('p', { class: 'muted small-print' }, `These are the default terms that come with ${name}. The operator is responsible for making sure they fit how they run this server and the laws that apply to them.`));
}
