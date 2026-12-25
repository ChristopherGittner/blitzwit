# Blitzwit ⚡

A self-hostable, open source live quiz game. The host shows questions on a big screen,
players join from their phones with a 6-digit PIN (or QR code), answer against the clock,
and race up the leaderboard to the podium.

The interface speaks English, German, Spanish, French, Italian, Portuguese, Dutch, Polish and
Turkish. All music and sound effects are synthesized live in the
browser, so there are no audio files and no third-party audio licenses.

## Features

- **Live games**: PIN + QR join, lobby with music, kick players, lock the game, reconnect after
  a dropped connection, keyboard control (Space / Enter / → = next), fullscreen.
- **Scored question types**: quiz (2–6 answers, single or multi-select), true/false, type answer
  (case- and accent-insensitive), slider (with tolerance), puzzle (put items in order),
  pin answer (tap the right spot on a picture), estimate (closest wins), match pairs, sort into
  groups, spot the odd one out, audio clip ("what is this sound?") and a **buzzer round** where
  the first player to buzz answers out loud and the host judges (live games only).
- **Opinion question types (no points)**: poll, scale, NPS scale (with NPS score), drop pin,
  word cloud, open-ended, brainstorm (collect ideas, then everyone votes).
- **Slides** between questions, **video** (YouTube or MP4 with start/end) and an
  **image reveal** effect that unblurs while the timer runs.
- **Team mode** (2–4 teams, auto-balanced), avatars, nickname word filter (EN + DE),
  random fun nicknames, streak bonus, double or no points per question.
- **Power-ups** (double points, 50/50, time freeze; each once per game), **battle royale** mode
  (wrong answers knock players out) and **achievement badges** on the podium.
- **Test game with bots**: try a quiz on your own against 10 bots, and join with your own phone or a
  virtual phone next to the host screen. Results are not saved.
- **TV / spectator view**: a read-only screen for a projector or a second display.
- **Live preview in the editor**: see each question on the big screen and on a player's phone while
  you type, results included. The phone can be used to try an answer.
- **Question bank**: save questions with tags and reuse them in any quiz.
- **AI quiz generator**: make a draft quiz from a topic or a pasted text, with Anthropic
  (Claude) or any OpenAI-compatible endpoint (OpenAI, Ollama, LM Studio, ...).
- **Self-paced challenges**: assign a quiz with a deadline; players use a link or QR code and
  play at their own pace. Results land in reports.
- **Themes and music**: six colour themes per quiz and three lobby music styles. Admins can
  upload soundtracks and set the default music for the lobby, the questions and the podium.
- **Accounts**: admins and hosts, each with their own library. Share quizzes with all hosts;
  others can host or duplicate a shared quiz, only the owner (or an admin) can edit it.
  Admins can turn sharing off.
- **Hosting without an account** (off by default): anyone can create and host quizzes. The quizzes
  stay on the presenter's computer, in a folder or in the browser; the server only keeps a copy
  during a game or challenge.
- **Help for question types** (`/#/help`, no login needed): what each type looks like on the big
  screen and on a phone, to try out, plus how it scores.
- **Quiz files**: export and import a quiz with its pictures and sounds as one `.blitzwit` file.
- **Sign-in options**: username/email + password, **passkeys**, **single sign-on** (GitHub and
  any OpenID Connect provider: Google, Microsoft, Authentik, Keycloak, ...). Optional **email sign-up**
  with confirmation link and password reset once you add an SMTP server, and optional
  **admin approval** of new accounts.
- **MCP endpoint** so AI agents (Claude, etc.) can create and edit quizzes for you, including a
  `generate_quiz` prompt.
- **Reports**: every live game and challenge is saved; per-player, per-team and per-question
  views; CSV export (UTF-8, semicolon-separated, opens correctly in Excel EN/DE).
- **Anonymous statistics**: daily totals of games, players, question types, languages and server health for
  admins, stored only on your server. Can be turned off.
- **Nine languages**: English, German, Spanish, French, Italian, Portuguese (Brazil), Dutch, Polish
  and Turkish. Blitzwit follows the browser until someone picks a language in the dialog.
- **Playful UI**: animated backdrop, pop-in animations, countdown ring, animated answer bars,
  leaderboard slide-ins, drumroll + fanfare podium with confetti and
  confetti cannons to fire, phone vibration on results.

All music and sound effects are synthesized in the browser, so there are no audio files.
See [ROADMAP.md](ROADMAP.md) for what's next.

## Install on a server

You need git and Docker with the Compose plugin (2.24 or newer).

```bash
git clone https://github.com/ChristopherGittner/blitzwit.git
cd blitzwit
cp .env.example .env      # then edit .env; every setting is optional
docker compose up -d --build
# open http://<your-server>:3000
```

For a server on the internet, put a reverse proxy with HTTPS in front
([nginx example](#behind-a-reverse-proxy)) and set these in `.env`:

```bash
LISTEN=127.0.0.1:3000
PUBLIC_URL=https://quiz.example.com
TRUST_PROXY=1
```

### Update

[Back up your data](#data-and-backups) first, then:

```bash
git pull
docker compose up -d --build
```

Running games end when the container restarts. Your settings survive the update because git
ignores `.env`. Don't edit `docker-compose.yml` itself: for changes that `.env` doesn't cover,
such as extra networks or labels, create a `docker-compose.override.yml`. Compose merges it
automatically and git ignores it too.

### Without Compose

```bash
docker build -t blitzwit .
docker run -d --name blitzwit --restart unless-stopped -p 3000:3000 -v blitzwit-data:/data blitzwit
```

### Settings

On the first visit to "Create & host quizzes" you create the admin account in the browser.
Do this right after the install, because the first visitor can claim it. Or set `ADMIN_USER` /
`ADMIN_PASSWORD` in `.env` to create it on startup. The admin adds more hosts under **Users**. Players never need an account.

| Variable         | Default | Meaning |
| ---------------- | ------- | ------- |
| `ADMIN_USER`     | `admin` | Username for the admin created on startup (only while no user exists). |
| `ADMIN_PASSWORD` | (empty) | Password for that admin. Empty = create the admin in the browser instead. |
| `LISTEN`         | `3000`  | Compose only: port, or address and port, on the server, e.g. `127.0.0.1:3000`. |
| `PUID`, `PGID`   | `1000`  | Compose only: numeric user and group that run the container and own the data. |
| `DATA_PATH`      | (volume) | Compose only: folder on the server for the data, e.g. `./data`, instead of the Docker volume. |
| `PORT`           | `3000`  | HTTP port of the app. Fixed when you use Compose. |
| `DATA_DIR`       | `/data` | Holds the SQLite database `blitzwit.db` and the `uploads/` folder. Fixed when you use Compose. |
| `PUBLIC_URL`     | (admin setting) | The address people use, e.g. `https://quiz.example.com`. Used for links in emails, SSO and passkeys. Overrides the "Public address" admin setting. |
| `TRUST_PROXY`    | (off)   | Behind a reverse proxy set it to the number of proxies in front (usually `1`), so rate limits see real client IPs. Leave it off when Blitzwit is reachable directly. |
| `MAX_PLAYERS`    | `500`   | Players per live game. |
| `MAX_GAMES`      | `200`   | Live games at the same time (each host can run 5). |
| `MAX_SOCKETS_PER_IP` | `100` | Open realtime connections per client IP. Raise it if a whole school shares one IP. |
| `MAX_SOUNDTRACK_MB` | `25` | Largest music file an admin can upload (Settings → Music). Files live in `DATA_DIR/music`. |
| `AI_GENERATOR` | – | `off` turns the built-in AI generator off for good: the server never contacts an AI provider and admins can't turn it on. The MCP endpoint keeps working. |

### Data and backups

Everything lives in `DATA_DIR`: users, quizzes, reports and challenges in the SQLite file
`blitzwit.db` (WAL mode), uploaded images in `uploads/`. To back up, stop the container and
copy the volume, or run `sqlite3 blitzwit.db ".backup backup.db"` while it runs.

With Compose, this writes everything to `blitzwit-backup.tar.gz` in the current folder:

```bash
docker compose stop
docker run --rm --volumes-from blitzwit -v "$PWD":/backup alpine \
  tar czf /backup/blitzwit-backup.tar.gz -C /data .
docker compose start
```

### User and group

Blitzwit runs as user and group 1000. To change that, set `PUID` and `PGID` in `.env` to numeric
ids (`id` shows your own) and run `docker compose up -d`. A short-lived `init` container then
gives the data to that user, for new and existing installs, so `docker compose ps -a` shows it as
exited. Set `DATA_PATH` to keep the data in a folder on the server. Use a folder only for
Blitzwit, because everything in it changes owner. Existing data is not moved there.

Without Compose, pass `--user 1500:1500` to `docker run` and mount a folder that this user can
write to.

### Users and roles

- **Admin**: everything a host can do, plus manage users and edit or delete any quiz.
- **Host**: creates, edits, hosts and assigns their own quizzes; sees their own reports;
  can host or duplicate quizzes that others shared.

Deleting a user moves their quizzes, reports and challenges to the admin who deleted them.
Disabling a user or changing a password signs that user out everywhere.

### Sign-in, sign-up and email

Everything here is under **⚙️ Settings** (admins only), stored in the database:

- **Public address**: filled in from your browser the first time you save. Email links are
  always built from it, never from the request.
- **Email (SMTP)**: host, port, encryption (STARTTLS / SSL/TLS), username, password, sender.
  "Save and send test email" checks it. Any provider works, e.g. your own mail server or the
  SMTP login of an existing mailbox.
- **Email sign-up** (needs SMTP): anyone can create a host account; the account works after
  the confirmation link is clicked. Optionally limited to email domains.
- **Admin approval** (off by default): new self-registered and SSO-created accounts wait until
  an admin approves them on the Users page. Admins with a confirmed email get notified.
- **Sharing quizzes** (on by default): when off, hosts only see their own quizzes and can't share
  them. Admins still see all quizzes. Shared quizzes are shared again once it is back on.
- **Statistics** (on by default): counts daily totals for the 📊 page, see
  [Statistics](#statistics).
- **AI quiz generator** (off by default): pick Anthropic (Claude, default model
  `claude-opus-5-5`) or an OpenAI-compatible endpoint (base URL ending in `/v1`, e.g.
  `http://ollama:11434/v1`), a model and an API key. The key is stored on the server and never
  sent to the browser. Each generation is one API request; hosts can run 20 per hour. Drafts
  always open in the editor for review.
- **Passkeys** (on by default): users add them under Account. They need HTTPS (or localhost).
  The first passkey login shows ten single-use recovery codes for signing in without the passkey.
  New ones can be created under Account.
- **Single sign-on**: add any OpenID Connect provider (issuer URL, client ID, client secret), or
  GitHub (client ID and secret of an [OAuth app](https://github.com/settings/developers)).
  Register the redirect URI shown there at your provider. Choose whether a first SSO login
  creates an account, and optionally limit it to email domains. Existing users can connect an
  SSO login under Account; a login whose verified email matches an existing confirmed account
  is connected automatically.

The SMTP password and SSO client secrets are stored in the database (never sent back to the
browser), so protect the data volume and its backups.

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
word cloud warm-up". The account page shows the exact config for your server, and the in-app guide at
`#/help/own-ai` walks hosts through the setup for Claude Code, Codex, VS Code, Cursor and others.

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
  client_max_body_size 30m;
}
```

### Security

See [SECURITY.md](SECURITY.md) for the deployment checklist (HTTPS, reverse proxy, backups)
and how to report vulnerabilities.

## Running a public server

If strangers will use your instance, Settings has what you need on the app side:

- **Legal pages**: imprint, privacy policy and terms of use, in English and German (other
  languages show the English text). Every screen links to the pages that have text, including the player join page.
- **Data retention**: game reports (player nicknames and answers) and finished challenges are
  deleted after the number of days you set.
- **Account deletion**: hosts can delete their own account and everything it owns under Account.
- **Content reports**: players can report a quiz from the join page, the lobby, the podium and
  challenges. Admins see the reports in Settings and can open or delete the quiz.
- **Storage limits**: upload storage per host (default 100 MB, adjustable per user on the Users
  page), quizzes per host (default 200) and uploads per hour (default 60). Admins are not
  limited. Unused uploads are deleted once a day, including those of deleted accounts.
- **Hosting without an account**: see below. It needs almost no disk space.
- **No external AI calls**: set `AI_GENERATOR=off` if you don't want the server to send quiz
  topics or texts to an AI provider.

Blitzwit uses no tracking, cookies or third-party fonts or CDNs. It counts
[anonymous daily totals](#statistics) unless you turn that off. It stores the login token in the
browser's local storage. You still have to write the legal texts yourself. This is not legal advice.

## Statistics

Admins find a 📊 page with totals for the last 7, 30 or 90 days or 12 months: games, players,
question types, themes, game modes, challenges, languages, page views, errors, response times and
dropped connections.

- The database only holds one number per day and item, such as "7 games with the forest theme". There
  are no IP addresses, names, visitor IDs, quiz titles or answers, and nothing leaves your server.
- When someone opens the app, the browser sends the displayed language and whether it is the start or a
  help page. It sends no ID or login with that.
- Players, languages and page views from 1 to 4 are shown as "fewer than 5". The database has the exact
  number.
- Test games are only counted as test games. Their bots don't count as players.
- **⚙️ Settings → Statistics** turns the counting off. Browsers then send nothing either.
- Mention the totals in your privacy policy.

## Hosting without an account

Turn it on under **⚙️ Settings → Hosting without an account**. "Create & host quizzes"
then opens the visitor's own quizzes directly, without a login. People with an account use the
**Log in** button at the top, or go to `/login`, e.g. `https://quiz.example.com/login`.

- **Where quizzes live**: in the browser's storage. In Chrome and Edge on a computer, presenters can
  pick a folder instead: every quiz is one `.blitzwit` file there, plus `reports/` and
  `question-bank.zip`. Changes made in the folder are picked up when the library opens. If a file
  was changed elsewhere and in the browser, both versions are kept. Folder access needs HTTPS (or
  `localhost`).
- **Reminder**: closing the site while a quiz is only in browser storage makes the browser ask first.
  Whoever stays gets a list of those quizzes and can export them all, as one zip that can be
  imported again. Phones often close tabs without asking.
- **During a game** the server keeps a copy in `DATA_DIR/live`. It is deleted when the game closes
  and on every restart. The report goes to the presenter's browser and is not stored on the server.
- **Self-paced challenges** stay in the database and `DATA_DIR/live-challenges` until 7 days after
  their deadline. The presenter's browser fetches the results when they open their library.
- **Limits**: 50 MB per game, 2 GB for everything together, 60 starts per hour and IP address,
  challenges up to 7 days. All can be changed. One address can run 20 games at the same time.
- **Content reports** keep the text of the reported quiz (not its pictures), because the server
  doesn't store the quiz. Admins can end the game or delete the challenge from the report.
- Behind a reverse proxy, set `TRUST_PROXY` (otherwise all visitors share one limit) and allow
  request bodies of 10 MB (nginx: `client_max_body_size 10m;`).
- Your privacy policy should mention that quizzes, nicknames and answers are processed during games.

A `.blitzwit` file is a zip with `quiz.json` and a `media/` folder.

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

### Adding a language

1. Add it to `src/shared/langs.ts`. The type check then lists everything that is missing.
2. Translate `src/web/locales/en.ts` and `src/web/locales/help/en.ts` into files with the new
   language code, and add them to the loaders in `src/web/i18n.ts` and `src/web/help/texts.ts`.
3. Add the emails in `src/server/mailTexts.ts` and a 3:2 flag in `src/web/flags/`.
4. Run `npm test`. It checks for missing texts, placeholders such as `{name}`, and the help examples.

The fonts cover Latin letters. Other scripts use the system font.

## Name and branding

"Blitzwit" and the speech-bubble-bolt logo are original to this project. A quick check
(Dec 2026) of app stores, GitHub, domains and web results found no quiz product using the
name. That check is not legal advice: before a public launch, search the
[EUIPO / TMview](https://www.tmdn.org/tmview/) and [USPTO](https://tmsearch.uspto.gov/)
databases (classes 9 and 41) or ask a trademark lawyer.

## Support

If Blitzwit is useful to you, you can [buy me a coffee ☕](https://buymeacoffee.com/christophergittner).
Signed-in hosts also see this link at the bottom of their quiz library; players never do.

## License

MIT, see [LICENSE](LICENSE). Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
