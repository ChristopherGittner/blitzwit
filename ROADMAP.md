# Blitzwit roadmap

The genre's paid tiers usually bundle the features below. Blitzwit implements them in its
own way. ✅ = in v0.1, then phases in suggested order.

## ✅ v0.1 – MVP (done)

- Live hosting with PIN + QR join, lobby, kick, lock, reconnect
- Question types: quiz (multi-select), true/false, type answer, slider, puzzle/order, poll
- Speed scoring, double/no points, streak bonus, scoreboard, animated podium
- Editor with images (upload/URL), validation, JSON import/export
- Reports with CSV export
- English + German, original synthesized music and sound effects
- Docker image, optional admin password

## Phase 2 – Team & classroom play

- **Team mode**: players join a team (or the host auto-assigns); team score = average or sum;
  optional "team talk" pause before answering
- **Self-paced / assigned games**: a link with a deadline; players answer at their own pace;
  results land in reports
- **Player identifier**: optional real-name field for classroom reports, alongside the nickname
- **Nickname filter**: block list (EN + DE) and host approval of names
- **PIN brute-force limits** per IP

## Phase 3 – More question types & media

- **Word cloud** (open text, no points) with live cloud animation
- **Open-ended** answer (host reviews, no auto-scoring)
- **Brainstorm**: players submit ideas, then vote
- **Pin-on-image**: tap the right spot on a picture
- **Video** questions (YouTube/self-hosted clip with start/end time)
- **Audio** questions (upload a clip)
- **Image answers** (pictures instead of text tiles)
- **Math formulas** (KaTeX) in questions and answers
- **Image reveal**: picture unblurs while the timer runs

## Phase 4 – Fun & customisation

- **Themes**: several colour themes + custom background image/logo per quiz
- **Music packs**: more synthesized lobby/question tracks, selectable per game, volume slider
- **Power-ups** (optional): double-or-nothing, 50/50, time freeze
- **Lobby mini-game** or emoji reactions while waiting
- **Podium avatars**: players pick a generated avatar on join
- **Accessibility**: high-contrast theme, larger text, screen reader labels for tiles

## Phase 5 – Accounts & sharing

- **Accounts**: multiple hosts with their own libraries (SQLite), roles (admin/host)
- **Folders & tags**, search in the library
- **Sharing**: share quizzes between hosts; public quiz gallery on the instance
- **Collaboration**: co-edit quizzes
- **Import** from spreadsheets (CSV/XLSX template) and common quiz formats
- **AI quiz generator** (optional, bring-your-own API key)

## Phase 6 – Reports & ops

- Rich reports: difficult questions, per-player drill-down, XLSX export, charts
- Report sharing link (read-only)
- Prometheus metrics, structured logs, multi-instance support (Redis adapter)
- More languages via community translations (the i18n files are plain key/value)
