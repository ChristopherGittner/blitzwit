# Security

## Reporting a vulnerability

Please do not open a public issue. Email the maintainers (address in the repository profile)
or use GitHub's private vulnerability reporting. We aim to answer within a week.

## Running Blitzwit on the internet

Blitzwit is built to be exposed to the internet, but a few things are up to you:

1. **Use HTTPS.** Put Blitzwit behind a reverse proxy (Caddy, nginx, Traefik) with a
   certificate. Passkeys only work over HTTPS, and tokens must not travel in plain text.
   Add `Strict-Transport-Security` at the proxy once HTTPS works.
2. **Set `TRUST_PROXY`** to the number of proxies in front of Blitzwit (usually `1`). Without it
   every visitor looks like the proxy's IP and rate limits hit everyone at once. Do **not** set
   it when Blitzwit is reachable directly: clients could then fake their IP.
3. **Set the public address** (`PUBLIC_URL` or Settings → Public address) to your real URL.
4. **Don't publish port 3000** to the internet when a proxy is in front: bind it to localhost
   with `LISTEN=127.0.0.1:3000` in `.env`.
5. **Back up the data volume** and keep the backups private: the database holds password
   hashes, session hashes, the SMTP password and SSO client secrets.
6. **Pick sign-up options to match your audience.** For a private server keep email sign-up off
   (admins create accounts) or turn on admin approval. Limit SSO auto-creation to your domains.
7. **Update** regularly (`git pull && docker compose up -d --build`).

## What the app does

- Passwords: scrypt with a random salt. Session, API, email and challenge tokens are random
  and stored only as SHA-256 hashes. Login takes the same time whether or not a user exists.
- Rate limits per IP (login, sign-up, emails, passkeys, SSO, PIN guessing, challenge joins) and
  per account (login). Caps on games per host, total games, players per game and realtime
  connections per IP.
- Every request body and realtime message is checked with zod schemas (types, sizes, allowed
  values); unknown fields are dropped. Quiz media URLs must be uploads or http(s).
- Uploads must really be PNG, JPEG, GIF or WebP (checked by file content) and are served with a
  sandboxing Content-Security-Policy.
- Strict security headers (Content-Security-Policy without inline scripts, frame-ancestors none,
  nosniff, same-origin referrer and opener policies, permissions policy).
- Authentication uses `Authorization: Bearer` tokens, never cookies, so cross-site request
  forgery does not apply. Tokens never appear in URLs.
- SSO uses the authorization code flow with PKCE, state and (OpenID Connect) nonce. GitHub logins
  are tied to the numeric account ID, and only confirmed email addresses count. Passkeys use WebAuthn with
  server-side challenges.
- Recovery codes for lost passkeys are random (80 bits), work once and are stored only as hashes.
- Email links come from the configured public address, never from the request's Host header.
- CSV exports escape spreadsheet formulas.
- The Docker image runs as an unprivileged user.
