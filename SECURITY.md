# Security

## What protects you today

| Layer | How |
|---|---|
| In transit | HTTPS/WSS (TLS 1.2+/1.3) via Caddy or your reverse proxy. The app refuses plain HTTP (except the emulator dev address). |
| Passwords | scrypt (N=2^15, r=8, p=1), 16-byte salt. Constant-time compare; same work for unknown emails. |
| 2FA | Mandatory TOTP at sign-up, replay-protected, plus 8 one-time recovery codes (stored hashed). TOTP secrets are encrypted at rest with AES-256-GCM using a key derived from `APP_SECRET`. |
| Sessions | 256-bit random tokens, only SHA-256 stored. Browser: HttpOnly, Secure, SameSite=Strict cookie. Devices: revocable from the portal; revoking drops the live connection immediately. Password change signs out every other device. |
| Abuse | Per-IP and per-email rate limits on sign-up, login and sensitive actions. Contacts must be mutual before anyone can beep you; blocking is silent. |
| Web | Strict CSP (no inline or third-party scripts), no framework, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, origin check on cookie requests. |
| Data | Live audio is relayed from memory and never written. Offline messages: off / RAM-only (default) / disk with retention, set by the admin. SQLite `secure_delete` is on. No analytics, no logs of who talked to whom (Caddy access log is discarded). |
| Container | Non-root user, read-only filesystem, all Linux capabilities dropped, `no-new-privileges`, memory limit. |

## Known limits (honest list)

* **Not end-to-end encrypted yet.** The server can see audio while relaying it. E2EE is the top roadmap item.
* No email verification or self-service password reset (there is no mail server). Admins can issue a temporary password; 2FA is still required.
* Rate limits live in memory and reset on restart.

## How OpenPTT stays patched

| What | How it's kept current |
|---|---|
| Server dependencies (`ws`, `qrcode`) | `npm audit` blocks any build with a high/critical advisory. Dependabot opens update PRs weekly and security PRs immediately. |
| Base image (Node 24 on Alpine) | The image is rebuilt **every Monday** with fresh Alpine packages (`apk upgrade`), even without code changes, and re-published as `latest`. |
| Published image | Scanned with Trivy before publishing; a high/critical vulnerability that has a fix fails the build. |
| Server code | CodeQL (security-extended queries) on every push and weekly. |
| Android libraries, GitHub Actions | Dependabot update PRs weekly. Third-party actions with publish rights are pinned to a commit. |
| Secrets | GitHub secret scanning with push protection. |

**Self-hosters:** you get these fixes by pulling the image. Run `docker compose pull && docker compose up -d` weekly, or automate it (cron, Watchtower). Your data in `/data` is untouched by updates; see [COMPATIBILITY.md](docs/COMPATIBILITY.md) for anything a release needs.

## Reporting a vulnerability

Please open a private security advisory on GitHub (Security → Report a vulnerability) instead of a public issue.
