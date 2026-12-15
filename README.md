# Blitzwit ⚡

A self-hostable, open source live quiz game. The host shows questions on a big screen,
players join from their phones with a 6-digit PIN (or QR code), answer against the clock,
and race up the leaderboard to the podium.

English and German are built in. All music and sound effects are synthesized live in the
browser, so there are no audio files and no third-party audio licenses.

## Features

- **Live games**: PIN + QR join, lobby with music, kick players, lock the game, reconnect after
  a dropped connection, keyboard control (Space / Enter / → = next), fullscreen.
- **Scored question types**: quiz (2–6 answers, single or multi-select), true/false, type answer
  (case- and accent-insensitive), slider (with tolerance), puzzle (put items in order),
  pin answer (tap the right spot on a picture).
- **Opinion question types (no points)**: poll, scale, NPS scale (with NPS score), drop pin,
  word cloud, open-ended, brainstorm (collect ideas, then everyone votes).
- **Slides** between questions, **video** (YouTube or MP4 with start/end) and an
  **image reveal** effect that unblurs while the timer runs.
- **Team mode** (2–4 teams, auto-balanced), avatars, nickname word filter (EN + DE),
  random fun nicknames, streak bonus, double or no points per question.
- **Self-paced challenges**: assign a quiz with a deadline; players use a link or QR code and
  play at their own pace. Results land in reports.
- **Themes and music**: six colour themes per quiz and three lobby music styles.
- **Accounts**: admins and hosts, each with their own library. Share quizzes with all hosts;
  others can host or duplicate a shared quiz, only the owner (or an admin) can edit it.
- **MCP endpoint** so AI agents (Claude, etc.) can create and edit quizzes for you.
- **Reports**: every live game and challenge is saved; per-player, per-team and per-question
  views; CSV export (UTF-8, semicolon-separated, opens correctly in Excel EN/DE).
- **i18n**: English and German, detected from the browser and switchable anywhere.
- **Playful UI**: animated backdrop, pop-in animations, countdown ring, animated answer bars,
  leaderboard slide-ins, drumroll + fanfare podium with confetti, phone vibration on results.

All music and sound effects are synthesized in the browser, so there are no audio files.
See [ROADMAP.md](ROADMAP.md) for what's next.

## Run with Docker

```bash
docker compose up -d --build
# open http://<your-server>:3000
```

Or without compose:

```bash
docker build -t blitzwit .
docker run -d --name blitzwit -p 3000:3000 -v blitzwit-data:/data blitzwit
```

On the first visit to "Create & host quizzes" you create the admin account in the browser.
Or set `ADMIN_USER` / `ADMIN_PASSWORD` to create it on startup. The admin adds more hosts
under **Users**. Players never need an account.

| Variable         | Default | Meaning |
| ---------------- | ------- | ------- |
| `ADMIN_USER`     | `admin` | Username for the admin created on startup (only while no user exists). |
| `ADMIN_PASSWORD` | (empty) | Password for that admin. Empty = create the admin in the browser instead. |
| `PORT`           | `3000`  | HTTP port inside the container. |
| `DATA_DIR`       | `/data` | Holds the SQLite database `blitzwit.db` and the `uploads/` folder. |
| `PUBLIC_URL`     | (auto)  | Base URL used in links that the MCP endpoint returns, e.g. `https://quiz.example.com`. |
| `TRUST_PROXY`    | (off)   | Set to `1` or `true` behind a reverse proxy, so rate limits see real client IPs. |
| `MAX_PLAYERS`    | `500`   | Players per live game. |

### Data and backups

Everything lives in `DATA_DIR`: users, quizzes, reports and challenges in the SQLite file
`blitzwit.db` (WAL mode), uploaded images in `uploads/`. To back up, stop the container and
copy the volume, or run `sqlite3 blitzwit.db ".backup backup.db"` while it runs.

If you bind-mount a host folder instead of a named volume, make it writable for the
container user (uid 1000): `sudo chown 1000:1000 ./data`.

### Users and roles

- **Admin**: everything a host can do, plus manage users and edit or delete any quiz.
- **Host**: creates, edits, hosts and assigns their own quizzes; sees their own reports;
  can host or duplicate quizzes that others shared.

Deleting a user moves their quizzes, reports and challenges to the admin who deleted them.
Disabling a user or changing a password signs that user out everywhere.

### MCP endpoint for AI agents

Blitzwit speaks the [Model Context Protocol](https://modelcontextprotocol.io) over
Streamable HTTP at `/mcp`. Create a token under **Account → API tokens**; the agent then acts
as you. Tools: `get_quiz_format`, `list_quizzes`, `get_quiz`, `create_quiz`, `update_quiz`,
`add_questions`, `delete_quiz`, `list_reports`, `get_report`, `create_challenge`.

Claude Code:

```bash
claude mcp add --transport http blitzwit https://quiz.example.com/mcp \
  --header "Authorization: Bearer bw_..."
```

Other MCP clients (JSON config):

```json
{
  "mcpServers": {
    "blitzwit": {
      "type": "http",
      "url": "https://quiz.example.com/mcp",
      "headers": { "Authorization": "Bearer bw_..." }
    }
  }
}
```

Then ask something like "Create a 10-question German quiz about the solar system with a
word cloud warm-up". The account page shows the exact config for your server.

### Behind a reverse proxy

Blitzwit uses WebSockets (Socket.IO on `/socket.io/`). With nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

## Development

Requires Node.js 22+.

```bash
npm install
npm run dev        # server on :3000 (watch) + Vite on :5173
npm test           # game, challenge and store tests
npm run typecheck
npm run build && npm start
```

Project layout:

```
src/shared   data model, scoring, quiz validation (used by server and client)
src/server   Express + Socket.IO server, game state machine, SQLite store (node:sqlite),
             MCP endpoint (mcp.ts), self-paced challenges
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
