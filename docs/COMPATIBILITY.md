# Versions and compatibility

Which Android app works with which server, what each release changed, and what you have to do when you upgrade. Updated with every release.

**Check your versions**

- **Server:** open `https://your-server/api/config` and look at `version` and `protocol`. Servers before 0.2.0 don't report a version.
- **App:** Settings → Server card → "OpenPTT app x.y.z · protocol N".

## Compatibility matrix

Rows are app versions, columns are server versions.

| App ↓ / Server → | 0.1.0 | 0.2.x | 0.3.x – 0.4.x |
|---|---|---|---|
| **0.4.0** | ✅ Works. Encrypted badge and ping show. | ✅ Full | ✅ Full |
| **0.3.2** | ✅ Works. Encrypted badge and ping show. | ✅ Full | ✅ Full |
| **0.3.1** | ✅ Works. Encrypted badge and ping show. | ✅ Full | ✅ Full |
| **0.2.1** | ✅ Works. Encrypted badge and ping show. | ✅ Full | ✅ Full |
| **0.2.0** | ✅ Works. Encrypted badge and ping show. | ✅ Full | ✅ Full |
| **0.1.0** | ✅ Full | ✅ Works. No Encrypted badge or ping in the app. | ✅ Works. No Encrypted badge or ping in the app. |

The **web Talk page** comes with the server (0.3.0 and later) and is always the same version as the server.

✅ full or works · ⚠️ works with limits (see notes) · ❌ not compatible

## Releases

| Version | Date | Protocol | Min Android | Server data changes | Upgrade notes |
|---|---|---|---|---|---|
| **0.4.0** | 2026-12-30 | 1 | 8.0 (API 26) | none | App installs over 0.2.0 and later. Server: pull and restart (web chat). No protocol change, so older apps keep working. |
| **0.3.4** | 2026-12-30 | 1 | 8.0 (API 26) | none | Server only (app stays 0.3.2). Pull and restart. Optional new settings: `OPERATOR_NAME`, `CONTACT_EMAIL`, `PRIVACY_URL`, `TERMS_URL`. |
| **0.3.3** | 2026-12-30 | 1 | 8.0 (API 26) | none | Server only (app stays 0.3.2). Pull and restart. |
| **0.3.2** | 2026-12-30 | 1 | 8.0 (API 26) | none | Installs over 0.2.0 and later. Server: optional (no server changes). |
| **0.3.1** | 2026-12-30 | 1 | 8.0 (API 26) | none | Installs over 0.2.0 / 0.2.1. Server: pull and restart. |
| **0.3.0** | 2026-12-30 | 1 | 8.0 (API 26) | none | Server only (app stays 0.2.1). Pull and restart; serve over https for the browser mic. |
| **0.2.1** | 2026-12-30 | 1 | 8.0 (API 26) | none | Installs over 0.2.0. Server: optional (no server changes). |
| **0.2.0** | 2026-12-30 | 1 | 8.0 (API 26) | none | **App: uninstall 0.1.0 once, then install 0.2.0** (signing key changed, see below). Server: pull and restart; no migration. |
| **0.1.0** | 2026-12-30 | 1 | 8.0 (API 26) | first release | First release. |

### What changed

**0.4.0**
- App: the Inbox is now **Messages**: an iMessage-style conversation per contact with bubbles, voice messages with a waveform, "Delivered" / "Saved" / "Not delivered" under what you sent, and beeps and live talks shown as small lines in the thread. Type in the message box or hold the mic to record a voice message. Kept in memory on the phone only.
- Web: the Talk page has the same chat: conversation list with previews and unread dots, bubbles, a hold-to-talk bar and a message box (Enter sends). On phones the list and the conversation are separate screens.
- Web: fixed inline styles being blocked by the site's security policy.

**0.3.4**
- Web: new branding: logo, landing banner on the sign-in page with feature icons, and a footer on every page.
- Web: default **Privacy Policy** and **Terms of Use** pages that describe what the server really keeps (including its current retention setting). Sign-up now asks people to agree to them.
- Server: `/api/config` also reports the retention setting and the operator's name and contact, for those pages. New optional settings `OPERATOR_NAME`, `CONTACT_EMAIL`, `PRIVACY_URL`, `TERMS_URL`.
- Repo: `DISCLAIMER.md` (no warranty, operator responsibility, not for emergencies) and a README banner.

**0.3.3**
- Server/web: new **Get the app** page (linked from sign-in and the menu) with Android download and install steps, and how to add OpenPTT to an iPhone or iPad Home Screen.
- Server/web: the site can be installed as a Home Screen web app (manifest and app icons).
- Server/web: browsers re-check code files after an update instead of using a cached copy for an hour.

**0.3.2**
- App: header badges and the Beep / Message / Voicemail buttons wrap to a new line on narrow screens, long handles or large fonts, instead of squeezing the ping badge.

**0.3.1**
- App: updated libraries (Android Gradle Plugin 9, Kotlin 2.5, Compose 2026.12, OkHttp 5, coroutines 1.11); builds against Android 17 (API 37.1). No visible changes; still runs on Android 8.0 and newer.
- Server: weekly auto-update script for self-hosters (see FAQ).

**0.3.0**
- Server/portal: **push-to-talk in the browser** (portal → Talk): hold-to-talk button or Space bar, beeps with Talk / Voicemail / Ignore, texts, voicemail, inbox, ping. Same protocol and audio as the app.
- Server: browsers sign the WebSocket in with the portal cookie, only from the server's own origin.
- Server image: Node 26 LTS; npm/npx/corepack removed from the runtime image; weekly rebuild with Alpine fixes; Trivy scan before publishing.

**0.2.1**
- App: talk plays through the **loudspeaker** by default; wired and Bluetooth headsets are used automatically. Switch in Settings.
- App: **hardware talk button**: hold Volume down, Volume up, or any extra button (PTT/XCover key) to talk while the app is open. Settings → Talk button.
- App: Settings page scrolls.

**0.2.0**
- App: 🔒 Encrypted badge and live ping (ms) in the header, with explanations in Settings.
- App: beeps can ring over the lock screen (full-screen notification permission).
- App: contact requests pop up with sound, with Add back / Ignore buttons in the notification.
- App: shows its own version in Settings.
- App: release APKs are signed with a permanent key, so future updates install over the old app.
- Server: reports `version` and `protocol` at `/api/config`.
- Portal: 🔒 Encrypted / Not encrypted badge next to the logo.
- Docs: setup guide PDF, infographic, screenshots, this chart, self-hosting FAQ.

**0.1.0**
- Relay server, web portal with 2FA, Android app, Docker deployment.

### One-time app reinstall (0.1.0 → 0.2.0)

The 0.1.0 APK was signed with a temporary key. From 0.2.0 on, every release is signed with the same permanent key. Android won't install an app over one signed with a different key, so moving from 0.1.0 to 0.2.0 needs:

1. Uninstall OpenPTT (long-press the icon → App info → Uninstall).
2. Install `openptt.apk` from the [latest release](https://github.com/Ceasar1010/openptt/releases/latest).
3. Sign in again: server address, email, password, 6-digit code.

Your account, contacts and settings live on the server, so nothing is lost. Later updates install over the top.

## How compatibility works

- **Protocol version** is the contract between apps (and the future ESP32 handheld) and the server: the WebSocket messages and audio format in [PROTOCOL.md](PROTOCOL.md). While both sides speak the same protocol version, any app version works with any server version.
- **New features are additive.** A newer server adds message types that older apps ignore; a newer app checks `/api/config` before using something the server may not have.
- **Breaking changes bump the protocol version.** The server will then keep accepting the previous protocol for at least one release, and this page will say which app versions stop working and when.
- **Server updates never need an app update on the same day.** Update the server first, then the apps.
- **Database migrations** are listed in the "Server data changes" column. Back up the data volume before upgrading across one.

## Keeping this page current (for maintainers)

For every release, before tagging `vX.Y.Z`:

1. Bump `versionName` / `versionCode` in `android/app/build.gradle.kts` and `version` in `server/package.json`.
2. Add a column and a row to the matrix and test the new app against the previous server and the old app against the new server.
3. Add a row to **Releases** and a **What changed** entry; fill in protocol, min Android, data changes and upgrade notes.
4. If the protocol changed, bump `PROTOCOL_VERSION` in `server/src/api.js`, update [PROTOCOL.md](PROTOCOL.md), and mark incompatible cells ❌ or ⚠️.
