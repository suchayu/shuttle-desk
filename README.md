# Shuttle Desk

Badminton tournament software. Runs a badminton tournament from the scorer's laptop: registrations, draws, the scoring desk, the venue
court screen and the public results website.

## Start the app (tournament day)

1. Start **Docker Desktop** and wait until it says it is running.
2. Open PowerShell in this project folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start.ps1
   ```

3. When it says the server started, open **http://localhost:8080** (the admin app).

Keep that PowerShell window open while the tournament runs; press **Ctrl+C** in it to stop the app.

Options:
- `-rebuild`: rebuild the admin app and public site first (after updating the code).
- `-screen-lan`: also show the court screen to TVs on the venue Wi-Fi at `http://<laptop IP>:8081`.

The court screen for a TV connected to the laptop: **Court screen ↗** in the admin header (or
http://localhost:8080/site/#/screen).

See [docs/DEPLOY.md](docs/DEPLOY.md) for publishing results to the website, backups and the full
tournament-day guide.
