# Badminton Tournament Software

Software for organizing and running badminton tournaments.

Replaces the old workflow: a REXX script ([CSV2024.rex](CSV2024.rex)) plus Excel sheets
for seeds and draws, with results uploaded by hand. `CSV2024.rex` is the reference for the
original registration/seeding rules. `2026_RedCross_Charity_Master_Test.csv` is fake test
data (with deliberate errors) in the current registration-form CSV format.

## Architecture

- **Admin side runs on the scorer's laptop:** Scala backend + PostgreSQL + Angular admin UI.
  One person imports registrations, manages draws and enters scores.
- **No point-by-point live scoring.** Players report the final game scores at the desk after
  the match; the scorer enters them then. The public site shows which matches are on which
  court (no running score), plus finished results, draws and standings.
- **Printable match cards** on **3 × 5 inch index cards**, one match per card (landscape):
  when a match is called to court, the scorer prints a card (players, event, round, court,
  boxes for 3 game scores, winner and initials). Players fill it
  in and bring it back; the scorer types it in. Cards can be printed one at a time or for a
  whole round.
- **Public side is static:** the Angular public site is hosted free on GitHub Pages
  (Cloudflare free tier in front). The backend *publishes* JSON snapshots that the public
  site reads; the public site never talks to the laptop directly.
- Scoring must keep working offline; publishing catches up when internet returns.
- Registration is imported from CSV for now; built-in online registration is a later goal
  (that would move the backend to a cloud host — keep it host-agnostic).

## Tournament rules

**Tournament days:** a tournament has a start and end date (one day up to 15 days). Each
event can be assigned to a day; an event without a day is played on the first day.

**Standard events (20):** Open, Senior (40+), U17, U13 — each with Men's/Boys Singles, Women's/Girls
Singles, Men's/Boys Doubles, Women's/Girls Doubles, and Mixed Doubles. A new tournament starts
with all 20.

**Choosing events:** until the start date the admin can remove standard events (and add them
back), add custom events (name, singles/doubles/mixed, gender, optional min age and/or "under"
age, e.g. U11 or Masters 60+), and change each event's entry limit and day. From the start date
the event list is locked. An event with a locked draw can't be changed; removing an event with
entries needs confirmation. Registrations for events not offered are flagged ("Event not
offered"). A custom event's players are imported from the CSV column with exactly its name.

**Entry limits:** singles events take up to 64 players; doubles and mixed doubles up to
32 teams by default (the admin can change the limit per event). Entries beyond the limit go on a
wait list in registration order.

**Age eligibility** is measured on the event's day (or the start date when the event has no day):
Senior = 40+, U17 / U13 = under 17 / under 13 on that day; custom events use their own ages.

**Scoring format (every event, set on Seeding & byes until the first result):** games per match
(1 or best of 3), points per game, and whether the game extends (win by 2, ending at the cap: 30
for games to 21, 21 for games to 15) or ends exactly at the target ("no extension": first to 30
wins, so a valid game is 30–0 … 30–29). Each event stores a flights format and a round-robin
format; the one used depends on the entry count when the draw is locked. Defaults:
- Flights: best of 3 games to 21, win by 2, max 30. **U13 and U17 events: best of 3 to 15, win
  by 2, max 21** (any event for under-17s or younger).
- Round robins (all age groups): **1 game to 30, no extension**.
- The results form and the match card follow the event's format (e.g. one score box per side for
  a single game to 30).
- Changing ends: at half the points, rounded up (one game to 30 → at 15). In a best of 3, after
  each game and at the halfway point of game 3 (11 for games to 21, 8 for games to 15). Printed on
  the match card.

**Format by entry count:**
- **Fewer than 8 entries → round robin.**
  - Ranking is by **total points scored** across all the entry's round-robin matches
    (cumulative score); ties broken by head-to-head result. The grid sheet lists players 1st to
    last once every match is played.
- **8 or more entries → A/B/C/D flights:**
  - **Only real matches count** (as in the Excel generic brackets' macro): a bye is not a win. A winner stays
    in their flight. A loser in Flight A (round 1 included) with **no real win drops to C**, with **one real win
    to B**; a loser in **C with no real win drops to D**; everyone else is out. So round-1 losers go to C, A round-2
    losers to B, C round-2 losers to D, a player with a round-1 bye who loses their first real match (A round 2)
    goes to **C**, and one who wins A round 2 then loses A round 3 goes to **B**. Nobody reaches B without a real win.
  - The dropping player takes their planned place if it is free (the place fed by the match they lost, or the C place
    kept from their own bye), else the first empty place in that flight from the top, else the admin is alerted
    ("No place in Flight B for …", Edit draw) and places them by hand. **No automatic byes in B, C or D:** a place
    nobody comes to stays an **empty place** until the admin fills it or gives a bye by hand.
  - Round 3 onward: otherwise single elimination within each flight; each flight has its own champion.
  - A minimum of more than 3 matches (extra matches after a third loss) is not built yet.
  - Draws locked before this rule (Dec 2026) keep the old fixed routing (`events.routing = 'fixed'`: a round-2 loser
    always dropped to B, byes left byes); draws locked from then on use `'real_wins'`.
  - Bracket of 8, 16, 32 or 64 with seeds in the same positions as the Excel generic brackets
    (16 draw, top to bottom: 1 v 16, 9 v 8, 5 v 12, 13 v 4, 3 v 14, 11 v 6, 7 v 10, 15 v 2), so seeds 1
    and 2 can only meet in the final. Byes go to the top seeds by default.
  - **More than 16 entries:** Flight A also has a third-place match between its two semi-final
    losers (code `A-3RD`). No other flight has one, and events with 16 or fewer entries don't.
- **Byes are placed by the scorer by hand** — the software does not auto-assign them.

**Admin can change the draw at any time**, even after it is locked and play has started:
- Swap players/teams between unplayed matches, move byes, change courts.
- Move a player to another flight (into an empty place, or swap with a player there) or add one from the wait list
  into an empty place; a change of flight is confirmed in a dialog first. With real-wins routing the place a player
  leaves stays empty (no bye); "Put back" returns it to being filled automatically.
- Withdrawals: walkover (counts as a win, so routing still applies) or replace from the wait list.
  In a round robin, players are never swapped or replaced in one match: use a walkover for one
  match, or withdraw the player from the round robin (all their matches stop counting).
- Mistakes can be undone: **Undo result** (any played match or walkover back to not played, with
  the knock-on preview), **Put the original player back** (undo a wait-list replacement while the
  match is unplayed; `matches.replaced_a/b`), and **Bring back** a withdrawn round-robin player
  (results count again; optionally undo walkovers recorded against them).
- Edit or undo a saved result. If the winner changes, show every downstream effect (who
  moves to which flight, which later matches are affected) and require confirmation.
- Every change needs a short reason, is written to a change log, republishes the public
  site, and reprints the match card if the match was already called.

**Registration rules carried over from the REXX script:**
- Skill level points: A+=8, A=7, B+=6, B=5, C+=4, C=3, D+=2, D=1; blank defaults to C (3).
- Doubles team level = sum of both players; an unregistered partner counts as double the
  registered player's level.
- Club names are normalized to short codes (e.g. "Capital Badminton Association" → CBA).
- Flag (don't silently fix): duplicate registrations, partner names that don't match a
  registration, same-gender mixed pairs, unregistered or "Request" partners, age-ineligible
  entries.
- Seeding: rank by team level; avoid same-club matchups in round 1.
- **Seeds and skill levels are admin-only.** Never show seed numbers, skill levels or level
  points on the public site or on printed match cards.

## Tech stack

| Layer    | Technology |
|----------|------------|
| Frontend | Angular (TypeScript, strict mode) |
| Backend  | Scala 3, built with sbt |
| Database | PostgreSQL |

Backend libraries (default choices — change here if we pick differently):
- HTTP: http4s + Cats Effect
- JSON: Circe
- DB access: Doobie
- Migrations: Flyway
- Tests: MUnit (with munit-cats-effect); Testcontainers for PostgreSQL integration tests

## Repository layout

```
docker-compose.yml   Local PostgreSQL 17 for the laptop
backend/             Scala 3 service (sbt); package `badminton`
  src/main/scala/badminton/
    domain/          Events catalog, tournament types
    importer/        CSV parsing and registration rules (pure; Rules.analyse)
    draw/            Seeding, flight bracket, round robin, progression, scoring, standings (pure)
    db/              Doobie repositories
    service/         Import, draw/desk/edit, public snapshot, publishing
    http/            Routes and JSON
  src/main/resources/db/migration/   Flyway SQL migrations (V1__..., V2__..., ...)
  src/test/resources/registrations-test.csv   Copy of the fake test CSV
frontend/            Angular 22 workspace (Vitest for tests, angular-eslint)
  projects/admin/    Admin app (scorer's laptop), dev server :4200, proxies /api → :8080
  projects/public/   Public site (GitHub Pages, hash URLs), dev server :4300; reads data/tournaments.json
                     (tournament picker) and data/t/<id>.json; the chosen tournament is ?t=<id> in the URL
  projects/shared/   Models and helpers used by both apps (imported as 'shared')
scripts/             start.ps1, backup.ps1, restore.ps1 (tournament-day helpers); "Start Shuttle Desk.cmd" runs start.ps1
docs/DEPLOY.md       GitHub Pages setup and tournament-day guide
.github/workflows/pages.yml   Builds the public site from main + results from the live-data branch
```

Key design points:
- Import is re-derivable: registrations + admin decisions (keyed by stable issue keys) →
  players/entries. Re-importing a CSV keeps decisions; events with a locked draw keep their entries.
  Changing the events (`EventService`) re-runs the rules on the stored registrations
  (`ImportService.refresh`), so ages and "not offered" flags follow the event list and days.
- Draws have two views on the public Draws tab and the admin Seeding & byes and Edit draw pages: **Bracket sheets**
  (default, like the Excel generic brackets: one sheet per flight A–D, or a points grid for round
  robins; shared `lib-draw-sheets` component) and **List**. Seeds show on the admin sheets only. In Edit
  draw the sheet is interactive: click a match (or a round-robin grid cell) to edit it, a correction marks
  the matches it would change in orange, and "Pick on bracket" chooses a swap player by clicking.
- **Up next by day** (`draw/PlayDay.scala`): the queue marks matches of events played on a later day than today
  (`QueueItem.later`; before the tournament "today" is the first day, after it every day counts; no day = the
  first day). The public "Up next" and court screen leave them out; the desk shows "Today" by default (today's
  matches plus earlier days' leftovers) and "All days" to start a later event early.
- Scoring desk: the admin picks the court when calling (default first free), can **move** a match on
  court to another court (card reprinted), **recall** an unplayed match from its court back to the queue
  (court freed, logged), and mark courts **Not in action** (`courts_off`). **Rest time**
  between a player's matches: 10 min adults, 20 min U13/U17 (`tournaments.rest_*_minutes`, pure rules in
  `draw/Rest.scala`); a resting player's match is blocked from being called until rested or the admin
  presses "Ready now" (or "+10 min" for later; `rest_overrides`).
- **Venue court screen** (`/screen` in the public app): every court, free / not-in-use courts, up next; a
  new call fills the screen for `tournaments.announce_seconds` (default 30). The laptop serves the public
  build at `/site/` with **live** data (`SiteRoutes`, every tournament, no batching), so calls show within
  seconds offline; `SCREEN_LAN_PORT` adds a read-only screen-only server on the LAN.
- **Spoken calls** (admin Announcements page, `AnnounceService`, pure rules in `draw/Announce.scala`): the
  court screen chimes and says each new call (court, event/round, names; optional clubs; once or twice) with the
  browser's voice. Per player (`name_pronunciations`, keyed by `player_key`): "Say it as" spelling (default; also
  from an optional CSV column "How to say your name"), "Don't say my name" (no names said or shown on the
  screen), or a recording (last option). Recordings stay off until an admin confirms the local recording laws
  (`tournaments.recordings_ack_*`), need consent (parent/guardian under 17), and are deleted the day after the
  tournament (hourly clean-up). Speech data and clips are only in the laptop's live `/site/` data (clips served
  only while the match is on court, by place in the call); never in published snapshots.
- Printable check-in list per day (`/checkin/<tid>` in the admin app): players alphabetical by last
  name with their events that day.
- Printable draw sheets for the boards (`/print/draw/<tid>/<eventId>`, opened from Seeding & byes and Edit draw):
  A4 landscape, one page per flight (`?flight=A` for one) or the round-robin grid on one page, title line only.
  Undecided places print blank; round-robin cells and totals with no result print blank. Seeds only with
  "Print seeds" (`?seeds=1`, warned first, page marked "ADMIN COPY").
- Seeding & byes: the order can be dragged or moved with arrows (saved per event as `entries.seed`). A saved order
  survives a re-import; entries without a saved seed (new ones) go at the bottom in level order
  (`DrawService.seeded`). "Download seeding (CSV)" saves every event's order (admin only: seeds and level points)
  to compare after a re-import; it is built in the admin app from each event's draw view.
- **Matches played dots** (admin only; `tournaments.min_matches`, set in the tournament Edit form, blank = off; pure rules in
  `shared/lib/played.ts`): in flights, red/yellow/green dots beside each name on the admin Seeding & byes and Edit draw
  sheets (latest place only) and lists show matches played against the promised minimum, per event; byes and walkovers
  don't count; an orange "out" tag when a player has no match left and is short. Not for round robins; never on the
  public site, court screen or printouts.
- Flight matches are all created at lock time with sources ("W:R1-3", "L:A2-1");
  `Progression.resolve` fills in players from results. A played match whose players change is
  reset and marked "needs replay". With real-wins routing, "L:" places in another flight are drop places filled by
  `Progression.run` (counts real wins, keeps a bye player's C place, first empty place, `Unplaced` → the
  `DrawSummary.alerts` shown on Edit draw); an undecided-forever place is `Slot.Open` ("Empty place", admin only,
  published and printed blank). A place the admin emptied is `matches.open_a/open_b` (with `manual_a/b`).
- The backend writes the public snapshots (`SnapshotService`) after changes, batched
  (`PublishService`, default 60 s from the first unpublished change; later changes join that batch, so a busy
  desk never holds publishing back): one file per tournament switched on with "Show on website"
  (`tournaments.show_on_website`, off by default) plus the picker list; switched-off tournaments'
  files are deleted. The website opens on today's tournament, else the next upcoming, else the most
  recent. With `PUBLISH_GIT=true` it amends and force-pushes the `live-data` branch.
  `SnapshotSuite` guards that no private data is published. Places still to be decided are published
  blank (only "Bye" is kept), never "Winner of R1-3" / "Loser of A2-1", so the admin can adjust the draw
  without setting public expectations; the admin app keeps showing where each place comes from.
- In production the backend also serves the built admin app (`ADMIN_DIR`), so the laptop runs
  one program at http://localhost:8080.

## Commands

Prerequisites: Java 21, sbt, Node 24, Docker Desktop running.

Database (run from repo root):
- `docker compose up -d` / `docker compose down` — start / stop local PostgreSQL on 127.0.0.1:5432
- Connection settings come from `DB_URL`, `DB_USER`, `DB_PASSWORD` (defaults match docker-compose).
- Migrations run automatically on backend startup via Flyway.

Whole app for tournament day: double-click `Start Shuttle Desk.cmd`, or
`powershell -ExecutionPolicy Bypass -File scripts\start.ps1` (starts Docker and the database, stops a copy still
holding port 8080, publishes from a sibling `shuttle-desk-data` folder if present; options `-rebuild`, `-screen-lan`,
`-no-publish`; see docs/DEPLOY.md for publishing and backups). `docker-compose.yml` pins the project name, so the
database volume stays the same if the folder is renamed.

Backend (run from `backend/`):
- `sbt run` — start the API at http://127.0.0.1:8080 (`HTTP_PORT` to change); only one sbt
  can run in `backend/` at a time, so stop it before running tests
- `sbt test` — all tests; database tests use Testcontainers and need Docker running
- `sbt scalafmtCheckAll` / `sbt scalafmtAll` — check / apply formatting

Frontend (run from `frontend/`):
- `npm install` — install dependencies
- `npx ng serve admin` / `npx ng serve public` — dev servers (:4200 / :4300)
- `npx ng test <admin|public|shared> --watch=false` — unit tests
- `npx ng lint` — linter for all projects
- `npx ng build admin` / `npx ng build public` — production builds

## Conventions

### Frontend
- Use standalone components, not NgModules.
- Organize code by feature folder (e.g. `import/`, `draws/`, `desk/`), API clients in `api/`,
  and models used by both apps in the `shared` library.
- All HTTP calls go through services; components do not call `HttpClient` directly.
- Frontend models mirror the backend's JSON API types.

### Backend
- Layers: routes (HTTP) → services (business logic) → repositories (Doobie SQL).
  Routes contain no business logic; repositories contain no business rules.
- Prefer immutable case classes and pure functions; side effects live in `IO`.
- Errors are modeled as typed domain errors and mapped to HTTP status codes in the routes layer.
- Format with scalafmt before committing.

### Database
- Every schema change is a new Flyway migration file. Never edit a migration that has
  already been applied; add a new one instead.
- Table and column names use `snake_case`; tables are plural (`players`, `matches`).
- Use foreign keys and `NOT NULL` constraints to enforce integrity in the database.

### API
- REST + JSON under `/api/...`.
- JSON fields use `camelCase`.

## Workflow

For any new feature, fix, or change, follow the `feature-workflow` skill
(`.claude/skills/feature-workflow/SKILL.md`): plan first and wait for approval,
work on a `feat/` or `fix/` branch, test, then propose a commit message.

**Every change goes through a branch** (`feat/`, `fix/`, `docs/`, `chore/`), including docs and
one-line fixes. Never commit directly to `main` (it is what runs on tournament day, and a push to it
rebuilds the public website); merge a branch into `main` only when the user explicitly says so. The one
exception is the `live-data` branch: the backend pushes published results there itself, and the copy of
the website workflow on it is kept in step with `main` (docs/DEPLOY.md).
