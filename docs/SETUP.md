# OpenPTT setup guide

From a bare Linux server to two phones talking, in about 45 minutes. You run one Docker container (the OpenPTT relay, web portal and API) behind HTTPS, then install the Android app on each phone.

The examples use the server `192.168.1.10` and the domain `ptt.example.com`. Replace them with your own values. Each step ends with a **Check**: a command and what a pass looks like. Do not move on until it passes.

## What you are building

- **openptt container**: relays live audio, beeps, voicemail and text between phones. Stores only accounts and contacts in SQLite. Live audio is never written to disk.
- **HTTPS front door**: the built-in Caddy, Nginx Proxy Manager, or a Cloudflare Tunnel. It encrypts everything between phones, browsers and your server.
- **Web portal** at `https://ptt.example.com`: sign-up with email, password and 2FA, contacts, devices, and the admin page.
- **Android app**: hold-to-talk, beeps, and iMessage-style messages. Signs in with the same account.

## Before you start

You need everything in this table before Step 1. Run each check on the server over SSH unless it says otherwise.

| Requirement | Minimum | Check command | Pass when |
|---|---|---|---|
| Linux, 64-bit | Ubuntu 22.04+, Debian 12+ or similar; amd64 or arm64 | `uname -m && cat /etc/os-release` | `x86_64` or `aarch64` |
| Free memory | 512 MB | `free -m` | available ≥ 512 |
| Free disk | 1 GB | `df -h /var/lib/docker` | Avail ≥ 1G |
| Docker Engine | 24.0 | `docker version --format '{{.Server.Version}}'` | 24.0 or higher |
| Docker Compose | v2 plugin | `docker compose version` | v2.x |
| Git and OpenSSL | any recent | `git --version && openssl version` | both print a version |
| Free host port | 8787 (only with your own proxy) | `ss -ltn 'sport = :8787'` | only the header line prints |
| A domain you control | a DNS record you can edit | log in to your DNS provider | you can add `ptt` under your domain |
| Public IP | your router's WAN address | `curl -4 -s ifconfig.me` | prints an IP, not 10.x / 192.168.x |
| Ports 80 and 443 | forwarded to this server or your proxy | from mobile data, open another site you host | it loads (skip if you use a Cloudflare Tunnel) |
| Authenticator app | on your phone | Aegis, 2FAS, Google Authenticator, 1Password | app installed |
| Android phone | Android 8.0 or newer | Settings → About phone | Android version ≥ 8 |

If ports 80/443 are not forwarded and you can't change the router, use a Cloudflare Tunnel in Step 5. It needs no open ports.

## Step 1: Prepare the server

Skip any part your server already has.

1. Connect: `ssh youruser@192.168.1.10`
2. Install Docker if it's missing (official script, adds the Compose plugin too):

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out and back in afterwards
```

3. Install Git and OpenSSL if missing: `sudo apt update && sudo apt install -y git openssl`

**Check**

```bash
docker run --rm hello-world && docker compose version
```

Pass: "Hello from Docker!" and a v2.x Compose version.

## Step 2: DNS

Point `ptt.example.com` at your public IP so phones on mobile data can reach the server. At your DNS provider add:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | ptt | your public IP | 300 (or Auto) |

A CNAME to another name that already points at your public IP works too. On Cloudflare, leave the proxy (orange cloud) off while the certificate is requested.

Phones on your Wi-Fi: if your router can't loop back to its own public IP, add a local DNS record (Pi-hole, router or AdGuard) mapping `ptt.example.com` to the server's LAN IP.

**Check** (from any computer)

```bash
dig +short ptt.example.com
```

Pass: prints your public IP. New records can take a few minutes.

## Step 3: Get the code and configure it

```bash
cd /opt && sudo git clone https://github.com/Ceasar1010/openptt.git
sudo chown -R $USER /opt/openptt && cd /opt/openptt/deploy
```

The settings live in `deploy/.env`. The installer in Step 4 writes it for you:

| Setting | Example | Notes |
|---|---|---|
| `DOMAIN` | `ptt.example.com` | the hostname from Step 2 |
| `PUBLIC_URL` | `https://ptt.example.com` | must start with https:// |
| `APP_SECRET` | output of `openssl rand -hex 32` | encrypts 2FA secrets; back it up and never change it |
| `ADMIN_EMAIL` | the email you'll sign up with | that account becomes admin |
| `BIND_IP` | `192.168.1.10` | where your proxy reaches the container; `127.0.0.1` for a tunnel on the same host |
| `HOST_PORT` | `8787` | any free port |
| `TRUST_PROXY` | `1` | set when a reverse proxy sits in front |
| `CHANNEL_MINUTES` | `10` | how long a channel stays open after a beep is accepted |

To fill it by hand instead: `cp .env.example .env && nano .env && chmod 600 .env`

**Check**

```bash
ls /opt/openptt/deploy/install.sh && git -C /opt/openptt log --oneline -1
```

Pass: the file path and one commit line print.

## Step 4: Start the container

Pick one way.

**Option A: guided installer (recommended)**

```bash
cd /opt/openptt/deploy && ./install.sh
```

It asks for your domain, admin email and how traffic reaches the server: **1** built-in Caddy, **2** Cloudflare Tunnel, **3** your own reverse proxy (then your LAN IP). It writes `.env` with a random `APP_SECRET`, builds the image and starts it.

**Option B: Portainer stack (prebuilt image)**

1. Portainer → Stacks → Add stack → name it `openptt` → Web editor.
2. Paste the contents of `deploy/docker-compose.portainer.yml`.
3. Under Environment variables add `GITHUB_OWNER=ceasar1010`, `APP_SECRET`, `PUBLIC_URL`, `ADMIN_EMAIL`, `BIND_IP`, `HOST_PORT=8787`.
4. Deploy the stack.

**Option C: same Docker network as your proxy.** If Nginx Proxy Manager runs in Docker on this host, you can skip the host port: run the `ghcr.io/ceasar1010/openptt-server` image on NPM's network and forward to `openptt:8080`.

**Check**

```bash
docker ps --filter name=openptt --format '{{.Names}} {{.Status}}'
curl -s http://192.168.1.10:8787/healthz
```

Pass: `openptt Up … (healthy)` and `{"ok":true}`. If not, run `docker logs openptt`. The most common cause is an `APP_SECRET` shorter than 32 characters.

## Step 5: Publish with HTTPS

**Built-in Caddy** (ports 80/443 forwarded straight to this server): choose mode 1 in the installer. Caddy gets the certificate by itself. Nothing else to do.

**Nginx Proxy Manager**

1. Hosts → Proxy Hosts → Add Proxy Host.
2. Details: Domain `ptt.example.com`, Scheme `http`, Forward host `192.168.1.10`, port `8787` (or `openptt` / `8080` with Option C). Access list **Publicly Accessible**, so phones on mobile data can connect; OpenPTT has its own login and 2FA. Turn on **Websockets Support** (required: without it the app connects but never goes online) and **Block Common Exploits**.
3. SSL: Request a new Let's Encrypt certificate, turn on **Force SSL**, **HTTP/2** and **HSTS**. Save.

Don't put an extra login page (Authelia, Authentik, basic auth) in front of OpenPTT: the Android app can't get past it.

**Cloudflare Tunnel** (no open ports): set `BIND_IP=127.0.0.1`, then in Cloudflare Zero Trust → Networks → Tunnels add public hostname `ptt.example.com` → service `http://localhost:8787`.

**Check** (from outside your network, e.g. a laptop on a phone hotspot)

```bash
curl -sI https://ptt.example.com | head -1
curl -s https://ptt.example.com/healthz
curl -si --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGVzdA==' https://ptt.example.com/ws | head -1
```

Pass: `HTTP/2 200`, `{"ok":true}` and `HTTP/1.1 101 Switching Protocols`. The browser shows a padlock.

## Step 6: Create the admin account with 2FA

The first account using `ADMIN_EMAIL` becomes the admin. Do this right away.

1. Open `https://ptt.example.com` → **Create an account**.
2. Enter the admin email, a display name, a handle (people add you with it, e.g. `@sam`) and a password of 10+ characters.
3. Scan the QR code with your authenticator app and enter the 6-digit code.
4. Save the 8 recovery codes somewhere safe. Each works once if you lose your phone.
5. Open **Admin** and choose:
   - **Allow new sign-ups**: leave on while people join; turn off for an invite-only server.
   - **Message retention**: **Off** keeps nothing at all (voicemail and text only reach people who are online). **RAM only** holds them for offline people until delivered, up to 24 hours. **Retention on** saves to disk for N days.

**Check**: the top menu shows **Admin**; signing out and in again asks for the 6-digit code after the password.

## Step 7: Install the Android app and make the first call

You need two accounts on two phones to test a call.

1. On the phone, download `openptt.apk` from the [latest release](https://github.com/Ceasar1010/openptt/releases/latest).
2. Open it and allow "Install unknown apps" for your browser when Android asks.
3. Open OpenPTT → Server `https://ptt.example.com` → email and password → 6-digit code.
4. Allow **Microphone** and **Notifications**. A small "OpenPTT: Online" notification stays while it's connected; that is what lets beeps arrive with the screen off.
5. Battery: Settings → Apps → OpenPTT → Battery → **Unrestricted**.
6. The second person signs up on the website and installs the app the same way.
7. Add each other: tap **+** and enter their handle. Both sides must add each other.
8. Test the beep: select the contact, hold the big button. They get a ring with **Talk / Voicemail / Ignore**. They tap Talk; now hold and speak.
9. Test direct talk: they open your contact's menu (⋮) and turn on **Allow direct talk**. Now your press plays on their phone right away.

**Check**: the header shows a green dot and "Online as @yourhandle"; the contact's dot turns green when they're online; their phone shows "<your name> is talking…" and plays your voice.

## Step 8: Final checklist

- [ ] `https://ptt.example.com` opens with a valid padlock from mobile data
- [ ] `http://ptt.example.com` redirects to `https://`
- [ ] Port 8787 is not reachable from the internet (`curl -m 5 http://<public IP>:8787/healthz` times out from outside)
- [ ] The admin account signs in only with password + 6-digit code
- [ ] Recovery codes are saved outside the phone
- [ ] Two phones show each other online (green dot)
- [ ] Press without direct talk → the other phone rings; Talk opens a live channel
- [ ] Press with direct talk on → the other phone plays your voice right away
- [ ] Revoking a device on the Devices page signs that phone out
- [ ] `.env` (APP_SECRET) and the data volume are backed up

## Running it

**Back up** `deploy/.env` (holds `APP_SECRET`) and the data volume (accounts and contacts). Without `APP_SECRET`, every 2FA setup stops working.

```bash
docker run --rm -v deploy_openptt-data:/data -v "$PWD":/backup alpine tar czf /backup/openptt-data.tgz -C /data .
```

**Update**

```bash
cd /opt/openptt && git pull && cd deploy && docker compose up -d --build
```

Portainer: Stacks → openptt → Pull and redeploy.

| What | Command |
|---|---|
| Live logs | `docker logs -f openptt` |
| Health | `docker inspect openptt --format '{{.State.Health.Status}}'` |
| Restart | `docker restart openptt` |

OpenPTT logs errors only. It never logs who talked to whom.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Container restarts in a loop | `APP_SECRET` missing or under 32 characters | `docker logs openptt`; set it in `.env`, then `docker compose up -d` |
| Website loads but the app stays "Connecting…" | Websockets Support is off in the proxy | turn it on and save |
| 502 Bad Gateway | the proxy can't reach the container | check `BIND_IP`, `HOST_PORT` and any firewall |
| Let's Encrypt request fails | DNS not pointing at you, port 80 closed, or Cloudflare proxy on | redo the Step 2 check |
| "That code is not right" at 2FA | phone clock is off | turn on automatic date and time |
| Locked out of 2FA | lost phone | sign in with a recovery code; an admin can reset your password |
| Contact shows "Waiting for them to add you back" | only one side added the other | they add your handle too |
| Press always beeps, never talks | they haven't allowed direct talk for you | they turn on Allow direct talk |
| No beeps when the screen is off | battery optimisation killed the connection | set OpenPTT's battery use to Unrestricted |
| Voicemail not delivered while offline | retention is Off | Admin → Message retention → RAM only |
