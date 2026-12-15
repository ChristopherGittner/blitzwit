# Blitzwit ⚡

A self-hostable, open source live quiz game. The host shows questions on a big screen,
players join from their phones with a 6-digit PIN (or QR code), answer against the clock,
and race up the leaderboard to the podium.

English and German are built in. All music and sound effects are synthesized live in the
browser, so there are no audio files and no third-party audio licenses.

## Features (v0.1)

- **Live games**: PIN + QR join, lobby with music, kick players, lock the game, reconnect after
  a dropped connection, keyboard control (Space / Enter / → = next), fullscreen.
- **Question types**: quiz (2–6 answers, single or multi-select), true/false, type answer
  (case- and accent-insensitive, multiple accepted answers), slider (with tolerance, closer = more
  points), puzzle (put items in order), poll (no points).
- **Scoring**: up to 1000 points per question (faster = more), double points or no points per
  question, answer streak bonus (+100 per streak step, max +500).
- **Game options**: shuffle answers, streak bonus on/off, show question text on player devices,
  random fun nicknames.
- **Editor**: create, reorder, duplicate, delete questions; images by upload or URL; time limits
  5 s – 4 min; validation before hosting; import/export quizzes as JSON.
- **Reports**: every finished game is saved; per-player and per-question view; CSV export
  (UTF-8, semicolon-separated, opens correctly in Excel EN/DE).
- **i18n**: English and German, detected from the browser and switchable anywhere.
- **Playful UI**: animated backdrop, pop-in animations, countdown ring, animated answer bars,
  leaderboard slide-ins, drumroll + fanfare podium with confetti, phone vibration on results.

See [ROADMAP.md](ROADMAP.md) for what's next.

## Run with Docker

```bash
docker compose up -d --build
# open http://<your-server>:3000
```

Or without compose:

```bash
docker build -t blitzwit .
docker run -d --name blitzwit -p 3000:3000 \
  -e ADMIN_PASSWORD=change-me \
  -v blitzwit-data:/data \
  blitzwit
```

| Variable         | Default | Meaning                                                                 |
| ---------------- | ------- | ----------------------------------------------------------------------- |
| `ADMIN_PASSWORD` | (empty) | Password for the quiz library, editor, hosting and reports. Empty = open. |
| `PORT`           | `3000`  | HTTP port inside the container.                                         |
| `DATA_DIR`       | `/data` | Where quizzes, reports and uploaded images are stored (JSON files).    |

Players never need the password. Back up by copying the data volume.

If you bind-mount a host folder instead of a named volume, make it writable for the
container user (uid 1000): `sudo chown 1000:1000 ./data`.

### Behind a reverse proxy

Blitzwit uses WebSockets (Socket.IO on `/socket.io/`). With nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
}
```

## Development

Requires Node.js 22+.

```bash
npm install
npm run dev        # server on :3000 (watch) + Vite on :5173
npm test           # game logic tests
npm run typecheck
npm run build && npm start
```

Project layout:

```
src/shared   data model, scoring, quiz validation (used by server and client)
src/server   Express + Socket.IO server, game state machine, JSON file store
src/web      React client: home/join, player, host big screen, editor, reports
src/web/audio.ts   the synthesizer for all music and sound effects
```

## Name and branding

"Blitzwit" and the speech-bubble-bolt logo are original to this project. A quick check
(Dec 2026) of app stores, GitHub, domains and web results found no quiz product using the
name. That check is not legal advice: before a public launch, search the
[EUIPO / TMview](https://www.tmdn.org/tmview/) and [USPTO](https://tmsearch.uspto.gov/)
databases (classes 9 and 41) or ask a trademark lawyer.

## License

MIT, see [LICENSE](LICENSE). Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
