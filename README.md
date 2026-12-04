# Shuttle Desk

Badminton tournament software. Runs a badminton tournament from the scorer's laptop: registrations, draws, the scoring desk, the venue
court screen and the public results website.

## Start the app (tournament day)

Double-click **Start Shuttle Desk.cmd** in the project folder. It:

1. starts Docker Desktop if it isn't running, then the database;
2. stops any copy of the app that is still running (whatever holds port 8080), so it is safe to run again;
3. builds the admin app and public site if they haven't been built yet;
4. publishes results to the website if the results folder `shuttle-desk-data` sits next to the project folder
   (see [docs/DEPLOY.md](docs/DEPLOY.md));
5. starts the app and opens **http://localhost:8080** (the admin app) in the browser when it is ready.

Keep that window open while the tournament runs; press **Ctrl+C** in it to stop the app.

The same from PowerShell in the project folder, with options:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -rebuild
```

- `-rebuild`: rebuild the admin app and public site first (after updating the code).
- `-screen-lan`: also show the court screen to TVs on the venue Wi-Fi at `http://<laptop IP>:8081`.
- `-no-publish`: don't push results to the website from this run.

The court screen for a TV connected to the laptop: **Court screen ↗** in the admin header (or
http://localhost:8080/site/#/screen).

## Printing

Print from Chrome or Edge. Each print page opens in a new tab and brings up the print dialog by itself.

| What | Where | Paper |
|------|-------|-------|
| Draw sheets for the boards (one page per flight, or the round-robin grid) | Seeding & byes or Edit draw → **🖨 Print Flight A–D**, **🖨 Print all flights** or **🖨 Print grid** | A4, landscape |
| Match cards (one match per card) | Seeding & byes → **Print round 1 match cards**; Scoring desk when a match is called | 3 × 5 inch index cards, landscape |
| Check-in list for a day | Events → **Print check-in list** | Your normal paper size |

**Print dialog settings.** Set these once; the browser remembers them for next time.
- **Destination:** your printer. Choose **Save as PDF** to keep a copy or to print somewhere else.
- **Layout:** **Landscape**. The draw sheets and match cards set their own size and orientation, so Paper size and
  Layout normally fill in by themselves; check they show **A4** (draw sheets) or the index card size (match cards).
- **More settings → Margins:** **Default**. Don't choose Minimum or Custom: the sheets already leave their own
  10 mm margin, and a different setting can shrink the page or push it onto two pages.
- **More settings → Headers and footers:** **off** (unticked). Otherwise the browser adds the date, the page title,
  the web address and page numbers to every sheet.
- **More settings → Scale:** **Default** (100%). Each bracket or grid is already sized to fill one page.
- **More settings → Background graphics:** either is fine. The flight colours and the shaded "same player" boxes in
  the grid print either way.

**Seeds** are not printed on the draw sheets unless you tick **Print seeds (admin copy, not for the boards)**. You are
asked to confirm, and every page then says "ADMIN COPY · SEEDS SHOWN · DO NOT POST". Don't put that copy on the boards.

**On the sheets:** places still to be decided are blank lines to write the winner on. In a round-robin grid, unplayed
boxes and the Total of anyone with no results yet are blank, ready for scores.

See [docs/DEPLOY.md](docs/DEPLOY.md) for publishing results to the website, backups and the full
tournament-day guide.
