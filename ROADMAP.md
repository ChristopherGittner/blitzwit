# Blitzwit roadmap

The genre's paid tiers usually bundle the features below. Blitzwit implements them in its
own way. ✅ = done, then phases in suggested order.

## ## ✅ v0.1 – MVP (done)

- Live hosting with PIN + QR join, lobby, kick, lock, reconnect
- Question types: quiz (multi-select), true/false, type answer, slider, puzzle/order, poll
- Speed scoring, double/no points, streak bonus, scoreboard, animated podium
- Editor with images (upload/URL), validation, JSON import/export
- Reports with CSV export
- English + German, original synthesized music and sound effects
- Docker image

## ✅ v0.2 – Premium features, accounts, MCP (done)

- Question types: pin answer, scale, NPS, drop pin, word cloud, open-ended, brainstorm + voting, slides
- Video questions (YouTube/MP4 with start/end), image reveal effect
- Team mode, avatars, nickname word filter (EN + DE), PIN brute-force limits
- Self-paced challenges with deadline, link and QR; results in reports
- Six colour themes per quiz, three lobby music styles
- SQLite storage, admin/host accounts, per-user libraries, quiz sharing
- MCP endpoint with per-user API tokens for AI agents

## ✅ v0.5 – Hosting without an account (done)

- Quizzes, question bank and reports on the presenter's computer (browser storage or a real folder)
- Temporary server copy during games and challenges, with size and rate limits
- `.blitzwit` quiz files with pictures and sounds

## Phase 3 – Still open from the premium list

- **Audio** questions (upload a clip)
- **Math formulas** (KaTeX) in questions and answers
- **Player identifier**: optional real-name field for classroom reports
- **Host approval** of nicknames

Phase 4 – Fun & customisation

- **Custom background image/logo** per quiz
- **Volume slider** and more question/podium tracks
- **Power-ups** (optional): double-or-nothing, 50/50, time freeze
- **Lobby mini-game** or emoji reactions while waiting
- **Accessibility**: high-contrast theme, larger text, screen reader labels for tiles

## Phase 5 – Accounts & sharing

- **Folders & tags**, search in the library
- **Public quiz gallery** on the instance
- **Collaboration**: co-edit quizzes
- **Import** from spreadsheets (CSV/XLSX template) and common quiz formats
- **Built-in AI quiz generator** (optional, bring-your-own API key; MCP already works today)
- **Single sign-on** (OIDC) and self-service password reset by email

## Phase 6 – Reports & ops

- Rich reports: difficult questions, per-player drill-down, XLSX export, charts
- Report sharing link (read-only)
- Prometheus metrics, structured logs, multi-instance support (Redis adapter)
- Even more languages via community translations (see "Adding a language" in the README)
