# OpenPTT relay protocol (v1)

Small on purpose, so any client (the Android app, a web page, an ESP32-S3 handheld) can speak it.

## Transport

* One WebSocket per device: `wss://<server>/ws` (TLS is terminated by the reverse proxy).
* **Text frames** are JSON control messages.
* **Binary frames** are audio.
* The server pings every 30 s; a client that misses a pong is dropped. Clients should reconnect with backoff (1, 2, 4 … 30 s).

## Authentication

1. Get a device token over HTTPS:
   `POST /api/auth/login` `{"email","password","code","client":"device","deviceName"}` → `{"token", "user"}`.
   Without `code` the server answers `{"needCode": true}` after checking the password.
2. First WebSocket message must be `{"type":"auth","token":"…"}` within 10 s.
   Success: `{"type":"ready","userId","handle","displayName","online":[ids]}`.
   Failure: `{"type":"auth_failed"}` then close code `4001`.
3. Tokens are revocable from the web portal (close code `4001` = signed out, do not retry).
4. **Browsers** (the portal's Talk page) send no auth message: the server signs the socket in from the
   portal's HttpOnly session cookie, and only when the `Origin` header is the server's own address
   (cross-site pages are refused with HTTP 403 before the upgrade). An expired cookie gets
   `auth_failed` and close code `4001`.

Device tokens are 256-bit random strings; the server stores only their SHA-256.

## Audio format

`mulaw16k`: 16 000 Hz, mono, G.711 µ-law, 1 byte per sample → 16 kB/s.
Send 20 ms frames (320 bytes). Any frame size works.

| Direction | Layout |
|---|---|
| client → server | `0x01` + µ-law bytes |
| server → client | `0x01` + sender user id (uint32, big-endian) + µ-law bytes |

## Rules

* Two people can interact only when **both** have each other as contacts.
* A blocked caller is told the target is `offline` (blocking is never revealed).
* **Direct talk**: if the target turned on *Allow direct talk* for you, pressing talk goes live.
  Otherwise pressing talk sends a **beep**; the target can `accept` (opens a two-way live channel for `CHANNEL_MINUTES`), choose `voicemail`, or `decline`.
* Limits: live talk 120 s per press, voice message 60 s, text 2000 chars.

## Client → server

| type | fields | meaning |
|---|---|---|
| `auth` | `token` | first message |
| `ping` | `t` | optional app-level ping → `pong` |
| `talk_start` | `to`, `mode`: `auto`\|`message` | start pressing. `auto` = live if allowed, else beep (or message if offline/DND) |
| *(binary)* | | audio frames while granted |
| `talk_end` | | release |
| `beep` | `to` | beep without talking |
| `beep_response` | `to` (caller id), `action`: `accept`\|`voicemail`\|`decline` | answer a beep |
| `text` | `to`, `body` | text message |
| `ack` | `id` | message received; server deletes its RAM copy |

## Server → client

| type | fields |
|---|---|
| `ready` | see above |
| `presence` | `userId`, `online` |
| `contacts_changed` | re-fetch `GET /api/contacts` |
| `talk_granted` | `to`, `talkId`, `mode`: `live`\|`message`, `codec`, `maxSeconds` → start sending audio |
| `talk_denied` | `to`, `reason`: `beeped`\|`offline`\|`not_contact`\|`invalid` |
| `talk_limit` | time limit hit, stop sending |
| `talk_done` | `to`, `status` (messages): `delivered`\|`queued`\|`offline`\|`too_short` |
| `talk_start` / `talk_end` | `from`, `talkId` — someone is talking live to you |
| `beep` | `from` |
| `beep_result` | `to`, `status`: `ringing`\|`offline`\|`dnd`\|`not_contact` |
| `beep_answer` | `from`, `action`, `channelMinutes` |
| `beep_handled` | `from`, `action` — another of your devices answered |
| `voice_message` | `id`, `from`, `createdAt`, `codec`, `data` (base64), `ephemeral` |
| `text_message` | `id`, `from`, `createdAt`, `body`, `ephemeral` |
| `text_result` | `to`, `status` |
| `error` | `error` |

`ephemeral: true` means the server kept no copy (retention off); don't `ack`.

## HTTP API (summary)

Auth with `Authorization: Bearer <token>` (apps) or the portal's HttpOnly cookie.

* `GET /api/contacts` → `{contacts:[{id,handle,displayName,nickname,allowDirect,blocked,mutual,canTalkDirect,online}], requests:[…]}`
* `POST /api/contacts {handle}` · `PATCH /api/contacts/:id {nickname?,allowDirect?,blocked?}` · `DELETE /api/contacts/:id`
* `GET/PATCH /api/me {displayName?, dnd?}` · `GET /api/sessions` · `DELETE /api/sessions/:id`

## ESP32-S3 notes

Everything above fits a microcontroller: `esp_websocket_client` over TLS, I2S mic (INMP441) and amp (MAX98357A) at 16 kHz, µ-law in a lookup table, a GPIO PTT button. Provision the device token once (e.g. QR code or serial) instead of typing a password on the device.
