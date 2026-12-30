<p align="center"><img src="docs/banner.png" alt="OpenPTT: self-hosted push-to-talk" width="100%"></p>

# OpenPTT

**Free, open-source, self-hosted push-to-talk.** Run your own relay in one Docker container, manage your account in the browser, and talk from an Android app: hold the button and your contact hears you, or they get a *beep* and decide.

* **Beep or talk direct.** By default, pressing on a contact *beeps* them. They can **Talk** (opens a two-way channel), send you to **Voicemail**, or ignore. People you trust can be set to **Allow direct talk**: press and say "hello, are you there?" and it plays on their phone right away.
* **Messages like you're used to.** Each contact has an iMessage-style conversation: bubbles, voice messages with a waveform, "Delivered" under what you sent, and beeps and talks shown in the thread. Hold the mic to record a voice message (up to 60 s). Chats stay in memory on your device only.
* **Private by design.** Encrypted in transit (TLS), shown by the 🔒 Encrypted badge in the app and portal. Live audio is never stored; the admin chooses whether offline voicemail is kept at all (off / RAM / disk).
* **Loudspeaker by default.** No holding the phone to your ear; headsets take over automatically.
* **Hardware talk button.** Hold Volume down/up, or a rugged phone's PTT key, to talk while the app is open.
* **Pop-up alerts.** Beeps ring as a high-priority notification, even with the screen off, with Talk / Voicemail / Ignore. Contact requests pop up too, with Add back / Ignore right in the notification.
* **Ping display.** The app shows the round trip to your server in ms (green < 150, amber < 400, red above), so you know if there will be a delay.
* **Your own accounts.** Email + password + mandatory 2FA (TOTP) and recovery codes. No Google or Apple login.
* **Push-to-talk in the browser.** The portal's **Talk** page works like the app: hold the button (or the Space bar) to talk, answer beeps, play voicemail. Handy on a computer, or on iPhone until there is an iOS app: add the site to your Home Screen and it opens like an app (the site's **Get the app** page shows how).
* **Web portal.** Sign up, manage contacts and who may talk direct, see and revoke devices, change password, delete account. Admins control sign-ups, retention and users.
* **Small and auditable.** Node.js server with 2 dependencies, SQLite, vanilla JS portal, Kotlin/Compose app.

**📄 [Setup guide (PDF)](docs/OpenPTT-Setup-Guide.pdf)** · [read it on GitHub](docs/SETUP.md) · [download the Android app](https://github.com/Ceasar1010/openptt/releases/latest)

**❓ [Self-hosting FAQ](docs/FAQ.md)** (proxy, firewall, Pi-hole) · **🔢 [Versions and compatibility](docs/COMPATIBILITY.md)** (which app works with which server) · **⚖️ [Disclaimer](DISCLAIMER.md)** (who is responsible)

![How OpenPTT works](docs/how-it-works.svg)

## Screenshots

| Contacts | Talking | Incoming beep | Messages | Settings |
|---|---|---|---|---|
| <img src="docs/screenshots/home.png" width="170" alt="Contacts with online status, Encrypted badge and ping"> | <img src="docs/screenshots/talk.png" width="170" alt="Holding the button to talk"> | <img src="docs/screenshots/beep.png" width="170" alt="Pop-up alert and Talk / Voicemail / Ignore dialog"> | <img src="docs/screenshots/chat.png" width="170" alt="iMessage-style conversation with texts, a voice message and a beep"> | <img src="docs/screenshots/settings.png" width="170" alt="Do not disturb, encryption and ping details"> |

**In the browser** (portal → Talk):

<img src="docs/screenshots/web-chat.png" width="640" alt="Web Talk page: conversation list, chat bubbles with a voice message, hold-to-talk bar and message box">

## Quick start (server)

Requirements: Linux host with Docker + Compose, a domain pointing at it, and ports 80/443 reachable (or Nginx Proxy Manager / Cloudflare Tunnel).

```bash
git clone https://github.com/Ceasar1010/openptt.git
cd openptt/deploy
./install.sh
```

The installer asks for your domain, admin email and how traffic reaches the server, writes `.env` (with a random `APP_SECRET`) and starts the stack. Then open `https://your-domain`, sign up with the admin email, and scan the 2FA QR code.

**Full step-by-step guide, with checks for every step:** [docs/SETUP.md](docs/SETUP.md) or the [PDF](docs/OpenPTT-Setup-Guide.pdf).

Other ways to run it:
* **Portainer:** paste `deploy/docker-compose.portainer.yml` as a stack.
* **Nginx Proxy Manager:** run without the Caddy profile, then add a proxy host → `http://<server-LAN-IP>:8787`, turn on **Websockets Support** and a Let's Encrypt certificate with **Force SSL**.

## Android app

Download `openptt.apk` from the [Releases](https://github.com/Ceasar1010/openptt/releases) page (built by GitHub Actions), allow install from unknown sources, enter your server address and sign in.

Build it yourself: open `android/` in Android Studio, or run `./gradlew assembleDebug`.

## Configuration (`deploy/.env`)

| Variable | Meaning |
|---|---|
| `DOMAIN`, `PUBLIC_URL` | Your public hostname / URL |
| `APP_SECRET` | ≥ 32 random chars. Encrypts 2FA secrets. **Back it up; don't change it.** |
| `ADMIN_EMAIL` | The account signing up with this email is admin |
| `CHANNEL_MINUTES` | How long a channel stays open after a beep is accepted (default 10) |
| `BIND_IP`, `HOST_PORT` | Where the container is exposed when you use your own proxy |
| `ANDROID_DOWNLOAD_URL` | "Download app" link in the portal |
| `OPERATOR_NAME`, `CONTACT_EMAIL` | Named on the default Privacy Policy and Terms pages (see [DISCLAIMER.md](DISCLAIMER.md)) |
| `PRIVACY_URL`, `TERMS_URL` | Your own policy pages instead of the defaults |

Retention (off / RAM / disk) and sign-ups are changed live in the **Admin** page.

## Development

```bash
cd server && npm install && npm test          # end-to-end tests
APP_SECRET=$(openssl rand -hex 32) DB_PATH=./dev.db PORT=8080 npm start
```
The Android emulator reaches your Mac's dev server at `http://10.0.2.2:8080`.

Protocol for new clients (web, desktop, ESP32): [`docs/PROTOCOL.md`](docs/PROTOCOL.md). Security model: [`SECURITY.md`](SECURITY.md).

## Roadmap

**Security**
- [ ] End-to-end encryption (per-device keys; the server relays bytes it can't read)
- [ ] Passkey (WebAuthn) sign-in
- [ ] Certificate pinning in the app; new-device sign-in alerts
- [ ] Optional WireGuard / pre-shared access in front of the server; fail2ban rules

**Features**
- [ ] Opus codec (≈ 8× less data than µ-law)
- [ ] Group channels
- [x] Volume-key and hardware PTT button (app open)
- [x] Push-to-talk in the browser
- [ ] Home-screen PTT widget; Bluetooth PTT buttons; talk button with the screen off
- [ ] Wake-ups when the app is closed via UnifiedPush (no Google)
- [ ] Read / heard receipts
- [ ] ESP32-S3 handheld client (same protocol)
- [ ] iOS app

## License

[AGPL-3.0](LICENSE): free to use, change and self-host. If you run a modified version for others, share your changes.

## Disclaimer

OpenPTT comes with **no warranty**. Whoever runs a server is responsible for it, its users' data, its privacy policy and following the law; the project's authors and GitHub are not. It is not for emergency or safety-critical use. Every server ships a default Privacy Policy and Terms of Use you can adjust. Read [DISCLAIMER.md](DISCLAIMER.md) before running a server for other people.
