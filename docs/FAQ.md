# Self-hosting FAQ

Answers for running OpenPTT behind your own proxy, firewall and DNS. For the full install, see the [setup guide](SETUP.md).

**Contents:** [Exposure and security](#exposure-and-security) · [Reverse proxy](#reverse-proxy) · [Firewall and router](#firewall-and-router) · [Pi-hole and local DNS](#pi-hole-and-local-dns) · [Network and performance](#network-and-performance)

## Exposure and security

**Is it safe to put OpenPTT on the internet?**
It is built for it, but anything public gets scanned. What OpenPTT does: every account needs a password and 2FA; logins, sign-ups and 2FA codes are rate-limited; sessions can be revoked from the Devices page; the portal sends a strict Content-Security-Policy; and the container runs read-only as a non-root user with no Linux capabilities. What you should do: keep the server and Docker updated, back up `APP_SECRET`, and turn off sign-ups in Admin if you only want invited people.

**Is it end-to-end encrypted?**
No. It is **encrypted in transit**: phones and browsers talk to your server over TLS (HTTPS / WSS), which is what the 🔒 Encrypted badge shows. Your server decrypts audio to relay it, so whoever runs the server could in principle listen. That is why you self-host it. End-to-end encryption is on the roadmap.

**What does the server store?**
Accounts (email, handle, password hash, encrypted 2FA secret), contacts and sessions, in SQLite. Live audio is never written anywhere. Voicemail and texts for offline people follow the admin's retention setting: **Off** (nothing kept), **RAM only** (until delivered or restart, max 24 h), or **disk** for N days.

**Can I keep it private, with no public exposure at all?**
Yes. Put the server and phones on a VPN such as Tailscale or WireGuard, and give it an HTTPS name on that network (e.g. `tailscale serve`, or your own certificate). The app only needs an `https://` address it can reach. Phones then have to be on the VPN to use it.

**Can I put Authelia, Authentik, Cloudflare Access or basic auth in front?**
Not on the OpenPTT hostname. The Android app talks to the API and WebSocket directly and can't get past a login page. OpenPTT has its own login with mandatory 2FA. If you protect other services with SSO, leave this one out.

## Reverse proxy

**What does the proxy need?**
Forward `https://ptt.example.com` to the container's port (8787 on the host, or 8080 inside Docker), with **WebSocket upgrade** enabled for `/ws`, a valid certificate, and `TRUST_PROXY=1` in `.env` so rate limits see the real client IP from `X-Forwarded-For`.

**Nginx Proxy Manager?**
Add a Proxy Host: scheme `http`, forward host/port to the container, **Websockets Support** on, **Block Common Exploits** on, Access list **Publicly Accessible**, then on SSL request a Let's Encrypt certificate with Force SSL, HTTP/2 and HSTS. If NPM runs in Docker on the same host, attach OpenPTT to NPM's network and forward to `openptt:8080`. Then no host port is published at all.

**Plain nginx?**

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1h;
}
```

**Caddy?** `ptt.example.com { reverse_proxy 127.0.0.1:8787 }`. WebSockets and certificates work automatically. The installer's mode 1 sets this up for you.

**Traefik?** A normal router + service to port 8080 works; Traefik passes WebSocket upgrades by default. Don't add a forward-auth middleware (see above).

**Cloudflare (orange cloud) or Cloudflare Tunnel?** Both work, including WebSockets. With the orange cloud, set SSL/TLS to **Full (strict)**. Cloudflare closes idle WebSockets after about 100 s; the app sends a ping every 5 s, so that never triggers.

**Push-to-talk in the browser can't use the microphone.**
Browsers only allow the mic on `https://` pages (or `localhost`), so serve the portal over HTTPS. Then allow the mic when the browser asks, or in the site settings (the icon left of the address). Your proxy must also keep the browser's `Origin` header (all common proxies do); the server refuses browser connections whose origin isn't its own address.

**Can it run under a subpath like `example.com/ptt`?** No. Give it its own hostname (`ptt.example.com`).

**502 Bad Gateway / app stuck on "Connecting…"?**
502 means the proxy can't reach the container: check the forward host and port, and that both are on the same Docker network if you use a container name. If the website loads but the app never goes online, WebSocket support is off.

**How do I keep the server patched?**
The image is rebuilt every week with the latest security fixes, and every build is scanned before it is published. To pick it up automatically, copy [`deploy/update.sh`](../deploy/update.sh) next to your `docker-compose.yml` and run it weekly from cron (instructions are at the top of the script). It pulls the new image, restarts, and rolls back to the previous image if the new one doesn't come up healthy. It logs to `update.log`. Using Portainer instead? Turn on its stack auto-update, or use Watchtower.

## Firewall and router

**Which ports do I open?**
Only **TCP 443** (HTTPS and WebSocket) and **TCP 80** (Let's Encrypt and the redirect to HTTPS), forwarded to your reverse proxy. Never forward 8787 or 8080; those are for the proxy only. OpenPTT uses no UDP.

**What can I turn on in my firewall (SonicWall, pfSense/OPNsense, UniFi, Fortinet…) to harden it?**
On the WAN → proxy rule for 443/80:
- **Intrusion prevention (IPS)**, gateway anti-virus and anti-spyware, and **botnet / known-bad-IP filtering** (on SonicWall: IPS, Gateway AV, Anti-Spyware, Botnet Filter; on pfSense/OPNsense: Suricata or Snort plus pfBlockerNG).
- **Geo-IP filtering**: allow only the countries your users are in. Remember travellers: a phone abroad will be blocked.
- **Flood / connection-rate protection** for the forwarded ports (SYN flood protection, max connections per source).
- **Put the server in a DMZ or its own VLAN**, with rules that let it reach only what it needs, so a compromised service can't reach the rest of your LAN.
- **Don't expose admin interfaces**: firewall management, Portainer, NPM's admin port 81, SSH. Reach those over VPN only.
- **Keep the firewall's own firmware updated.**

**Will SSL/TLS inspection (DPI-SSL) break it?**
Server-side inspection of your own site needs your certificate loaded on the firewall and is rarely worth it here. Client-side DPI-SSL on your LAN can break the app, which only trusts real certificates. If phones on your network can't connect but phones on mobile data can, exclude your OpenPTT hostname from client DPI-SSL.

**My firewall drops idle connections. Will talks cut out?**
No. The app pings the server every 5 seconds and the server pings every 30 seconds, which keeps the connection alive through firewalls and carrier NAT with short idle timeouts.

**Do I need fail2ban?**
Not for OpenPTT itself: it rate-limits logins and 2FA attempts in the app, and it doesn't log failed logins to a file fail2ban could read. Use fail2ban or CrowdSec on SSH and your proxy if you like.

## Pi-hole and local DNS

**The app works on mobile data but not on my home Wi-Fi.**
Your router probably can't "loop back" (NAT hairpin): from inside, your public IP doesn't lead back to your own server. Fix it with a local DNS record that points the hostname at the server's LAN IP:
- **Pi-hole**: Settings → Local DNS Records → add `ptt.example.com` → `192.168.1.10` (the host running your proxy). Or a Local CNAME to a name that already has a local record.
- **Router / AdGuard Home / Unbound**: add the same host override.

The certificate still matches because the name is the same.

**Pi-hole says "Config items set via environment variables cannot be changed via the API".**
Your Pi-hole v6 sets its local records with `FTLCONF_dns_hosts` in its `docker-compose.yml`, which makes them read-only in the web UI. Add the record to that variable (entries separated by `;`, e.g. `192.168.1.10 ptt.example.com`) and recreate the container: `docker compose up -d`. DNS is briefly unavailable while it restarts.

**I added the record but it still says "not found".**
Pi-hole (and the phone) cached the earlier "doesn't exist" answer. Run `pihole reloaddns` (or `docker exec pihole pihole reloaddns`) to clear Pi-hole's cache, then toggle Wi-Fi on the phone.

**Pi-hole is blocking it?**
OpenPTT doesn't use any third-party domains, so blocklists don't affect it. Check Pi-hole's Query Log for your hostname if in doubt.

**My phone ignores Pi-hole.**
Android "Private DNS" (DNS-over-TLS) bypasses your local DNS, so the local record isn't used. Either turn Private DNS off on that phone, or make sure NAT loopback works on your router.

## Network and performance

**How much data does it use?**
About 130 kbit/s while someone is talking (16 kHz audio, about 1 MB per minute of talk), and almost nothing while idle. A more efficient codec (Opus) is on the roadmap.

**What does the ping in the app mean?**
The round trip between the phone and your server, measured every 5 seconds. Under 150 ms (green) feels instant; 150 to 400 ms (amber) gives a short lag; above 400 ms (red) words arrive noticeably late, usually a weak mobile signal or a congested uplink at home.

**How many users can one server handle?**
Relaying is light: a small VM or a Raspberry Pi 4 handles dozens of simultaneous talks. Your home upload speed is usually the limit: each live talk needs about 130 kbit/s up and down through the server.

**Does it work behind carrier-grade NAT (CGNAT) at home?**
Not with port forwarding, because you have no public IP. Use a Cloudflare Tunnel or a VPN instead (see above).
