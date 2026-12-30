# Disclaimer and operator responsibility

**Short version:** OpenPTT is free software you run yourself. Whoever runs a server is responsible for it. The people who write OpenPTT, and the sites that host its code (such as GitHub), are not.

## No warranty

OpenPTT is provided **"as is", without warranty of any kind**, express or implied, including merchantability, fitness for a particular purpose, security, availability and non-infringement. This repeats sections 15 and 16 of the [AGPL-3.0 license](LICENSE), which governs the software.

## Who is responsible

- **The project's authors and contributors** publish source code. They do not run your server, do not see its data, do not provide a service to its users, and are not responsible for how anyone deploys, configures, changes or uses the software.
- **GitHub and other code hosts** only host the source code and release files. They have no part in any OpenPTT server.
- **The operator** (the person or organization who installs and runs a server) is solely responsible for that server, including:
  - its security, updates, backups and who is allowed to sign up;
  - its **privacy policy and terms of use**, and the data it keeps (the admin chooses retention);
  - following the laws that apply to them and their users, for example privacy and data-protection laws (GDPR, CCPA and similar), laws on recording conversations and consent, telecom and lawful-access rules, export rules, and laws protecting children;
  - responding to their users, abuse reports and legal requests.

## Intended use

OpenPTT is made for **lawful, personal and small-group voice messaging between people who have agreed to talk to each other**. Any other use is at the operator's and user's own risk. The authors do not support, and are not responsible for, use that is illegal, harmful, abusive, or outside this purpose, such as harassment, stalking, covert recording or surveillance of people without consent, spam, or attacks on others.

## Not for emergencies or safety-critical use

Do not rely on OpenPTT for emergency communication, public safety, medical, industrial, aviation, marine or any other use where a delayed or missed message could cause injury, death or serious loss. In an emergency, call your local emergency number.

## Default Privacy Policy and Terms

Every server shows a default **Privacy Policy** (`/#/privacy`) and **Terms of Use** (`/#/terms`), linked from the footer and the sign-up form. They describe how the software actually behaves, including the server's current retention setting, and they name the operator if you set:

| Variable | Shown as |
|---|---|
| `OPERATOR_NAME` | Who runs the server (for example your name or club). Defaults to "the administrator of *your-domain*". |
| `CONTACT_EMAIL` | Where users send privacy and data requests. |
| `PRIVACY_URL`, `TERMS_URL` | Use your own policy pages instead of the defaults. |

The defaults are a **starting point, not legal advice**. Operators should read them, change them if they don't fit, and get advice from a lawyer where they live if they serve the public.

## Trademarks and names

Running a server called OpenPTT doesn't make it an official or endorsed service. If you run a public or commercial service, use your own name for it (`APP_NAME`).

---

*This file is not legal advice and doesn't create any contract or obligation for the project's authors.*
