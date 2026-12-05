# Running a tournament and publishing results

This guide is for whoever runs the scorer's laptop. Everything runs on that one laptop; the public
website on GitHub Pages only receives a results file.

## What you need on the laptop

- Docker Desktop (running), Java 21, sbt, Node 24, Git
- This project folder

## One-time setup: the public website

1. **Repository.** Put this project in a GitHub repository. It must be **public** for free GitHub Pages.
   Only public information is ever published (names, clubs, draws, results, courts, standings).
2. **Turn on Pages.** In the repository: *Settings → Pages → Source: GitHub Actions*.
   The workflow `.github/workflows/pages.yml` builds the site from `main` and adds the latest results.
3. **Create the results branch.** In a terminal, outside this project folder:

   ```powershell
   git clone https://github.com/<you>/<repo>.git site-data
   cd site-data
   git switch --orphan live-data
   git checkout main -- .github/workflows/pages.yml
   git commit -m "Results branch"
   git push -u origin live-data
   ```

   `site-data` is the folder the laptop writes results into. Keep it. The branch keeps a copy of the
   website workflow: GitHub only starts a build for a push whose commit contains it. If you change
   `.github/workflows/pages.yml` on `main`, copy it here too (`git checkout origin/main -- .github/workflows/pages.yml`,
   then `git commit --amend --no-edit` and `git push --force`).

   The laptop pushes only when the published results changed, so GitHub builds the website only when there
   is something new (a build takes about 2 minutes).
4. **Tell the backend to publish there.** Name the folder `shuttle-desk-data` and put it next to the project
   folder: the start script (`Start Shuttle Desk.cmd` / `scripts\start.ps1`) then publishes from it by itself
   (`PUBLISH_GIT=true`, `PUBLISH_DELAY_SECONDS=300`). Anywhere else, set it before starting:

   ```powershell
   $env:PUBLISH_DIR = "C:\path\to\site-data"
   $env:PUBLISH_GIT = "true"
   ```

   The laptop must be able to `git push` (sign in to GitHub once, e.g. with GitHub Desktop or
   `git credential-manager`).
5. **Optional, Cloudflare.** Point your own domain at GitHub Pages through Cloudflare (free plan):
   add a CNAME record to `<you>.github.io` and set the custom domain in *Settings → Pages*.

The site is at `https://<you>.github.io/<repo>/`. Results appear at most `PUBLISH_DELAY_SECONDS` after the
scorer saves them (5 min with the start script; changes made meanwhile go in the same batch, and a busy desk
doesn't hold it back), plus about 2 minutes for GitHub to build the site.

## Tournament day

1. Double-click **Start Shuttle Desk.cmd** (or run `powershell -ExecutionPolicy Bypass -File scripts\start.ps1`).
   It starts Docker Desktop and the database, stops a copy of the app left running, and starts publishing.
2. The admin app opens at **http://localhost:8080** when it is ready.
3. Start automatic backups in a second window (e.g. to a USB stick or OneDrive folder):
   `powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -Folder "D:\Backups" -EveryMinutes 5`

In the admin app:

| Step | Page |
|---|---|
| Create the tournament (name, start and end date, venue). **Edit** changes the details; **Delete** removes the tournament and everything in it (type its name to confirm) | Tournaments (dates also via **Change dates** on Events) |
| **Before the start date:** pick the events (remove, add back, add custom ones), set each event's day and entry limit | Events |
| Upload the registration CSV, decide every "must fix" problem (ages are checked on each event's day) | Import & fix |
| Print each day's check-in list (players by last name, with their events that day) | Events → Print check-in list |
| Seed each event: drag players into order (or use the arrows), mark byes | Seeding & byes |
| Before re-importing registrations: save every event's seeding to compare afterwards. A saved order is kept on re-import; new entries go at the bottom of their event | Seeding & byes → ⬇ Download seeding (CSV) |
| Print the draw sheets for the boards (A4 landscape, one page per flight or the grid; no seeds unless "Print seeds" is ticked). In the print dialog set Margins to Default and untick Headers and footers once. Text cut at one edge? Move it with **Sheet position** at the top of the print tab (1 mm steps, remembered on the laptop) | Seeding & byes or Edit draw → 🖨 Print |
| Check the lists | Entries |
| Re-seed or reorder, set byes, set round-robin scoring, then **Lock draw** | Seeding & draws |
| Call matches to courts (prints the 3 × 5 match card), type in returned cards | Scoring desk |
| Multi-day tournaments: the queue and the website's "Up next" show today's matches (plus any left over from earlier days). To start a later day's event early, choose **All days** on the Scoring desk | Scoring desk |
| Promised a minimum number of matches (e.g. 3)? Set **Minimum matches promised** in the tournament's Edit form. In flights, dots beside each name show matches played (red, yellow, green; byes and walkovers don't count); **out** marks a player with no match left who is short, so you can arrange an extra game. Admin only | Tournaments → Edit; then Seeding & byes / Edit draw |
| Fix anything later: corrected scores, swaps, walkovers, withdrawals — each needs a reason | Edit draw |
| **Show on website** (off until you switch it on), see what is published, **Publish now**, pause publishing | Publish (click the status in the top-right corner) |

Every tournament switched on appears in the public site's tournament picker, so past tournaments stay
online as an archive. The site opens on today's tournament, else the next upcoming one, else the most
recent. Switching a tournament off removes it from the website at the next publish.

**No internet at the venue?** Keep scoring. The Publish page shows "Waiting to push"; it retries by
itself and sends everything when the connection is back.

**Printing match cards.** Load 3 × 5 in index cards in the printer's manual tray and choose paper size
"3 × 5 in" / "Index card", landscape, margins none. Cards open in a new tab and print automatically.
If the printer puts the print off-centre (text cut at one edge), use **Card position** at the top of the card
tab to move it left/right or up/down in 1 mm steps and print again; the laptop remembers it for later cards.

**Courts and rest time (Scoring desk).** Pick the court in the queue before pressing **Call** (it suggests
the first free court); **Move to court** moves a match that is already on court and reprints its card.
**Recall to queue** takes a match that was called by mistake (or whose players aren't there) off its court:
the court is free again and the match goes back to the queue; throw away its printed card.
Select a free court to mark it **Not in action** (broken net, etc.). A player who has just played rests
before their next match — 10 minutes for adults, 20 for U13/U17 (change both under **Rest time & court
screen**). A resting player's match can't be called until they are ready: press **Ready now** if they
agree to play early, or choose **Ready in** 5–60 minutes (counted from now, so it can shorten or lengthen
the rest) and press **Set time**.

**Court screen on a TV.** A full-screen display of every court, free courts and the next matches; each
new call fills the screen for 30 seconds (change it under **Rest time & court screen**). It runs on the
laptop with live data, so calls show within seconds and it works without internet. Text sizes itself to the
screen (any TV size, landscape or portrait, any number of courts); long names shrink to fit.
- **TV connected to the laptop (HDMI):** click **Court screen ↗** in the admin header (or open
  `http://localhost:8080/site/#/screen`), drag the window to the TV and press F11 for full screen.
- **TV or second computer on the venue Wi-Fi:** start with
  `powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -screen-lan`, then open
  `http://<laptop's IP address>:8081` on the TV (find the IP with `ipconfig`). Allow Java through the
  Windows firewall when asked. Port 8081 only serves the screen — never the admin app or any change.
- The public website has the same page (`/#/screen`), but it can lag a few minutes behind.

**Spoken calls (Announcements page).** The court screen says each call out loud: a chime (Tring-tring,
Ding-dong or Airport), the court, event and round, then the players, once or twice (and club names if you
switch that on). Click **Turn on sound** once on the TV when the screen opens — browsers only play sound after
a click. Edge has the most natural voices. For each player choose how the name is said:
- **Say it as** (the default): the computer voice; type a sound-alike spelling only if it gets the name wrong
  ("shi-VAWN"). The registration CSV may have a "How to say your name" column; it fills this in.
- **Don't say my name**: the call gives only the event and court, and the screen hides the names.
- **Recording** (last option): the player says their name into the laptop microphone. Recordings are **off**
  until you switch them on and confirm you checked the local rules on recording voices (biometric and privacy
  laws, children's safeguarding). Each recording needs the consenting person's name — a parent or guardian for
  under-17s. Recordings are deleted automatically the day after the tournament's last day (or use **Delete all
  recordings now**). They are never published; backups made during the tournament do contain them, so keep
  those backups private.

## If the laptop fails

1. On another laptop with this project and Docker, restore the latest backup (stop any backend first):
   `powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -File "D:\Backups\badminton_<time>.dump"`
2. Start with `scripts\start.ps1` and carry on. The public site keeps showing the last results meanwhile.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | match `docker-compose.yml` | Database connection |
| `HTTP_PORT` | `8080` | Admin app and API port |
| `ADMIN_DIR` | `../frontend/dist/admin/browser` | Built admin app served by the backend |
| `PUBLIC_DIR` | `../frontend/dist/public/browser` | Built public site served at `/site/` (venue court screen, live data) |
| `SCREEN_LAN_PORT` | not set | If set (e.g. `8081`), also serve the court screen read-only on the local network |
| `PUBLISH_DIR` | `../site-data` | Where `data/` (tournament list + one file per shown tournament) is written (default: a local folder the backend serves at /data for the local public site) |
| `PUBLISH_GIT` | `false` | Commit and push after writing |
| `PUBLISH_DELAY_SECONDS` | `60` (start script: `300`) | Publish this long after the first unpublished change; later changes join the same batch |
