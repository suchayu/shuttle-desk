@echo off
rem Double-click to start Shuttle Desk for tournament day (database, app, browser). Keep this window open.
rem Options can be added in a shortcut, e.g. "Start Shuttle Desk.cmd" -rebuild   (see scripts\start.ps1).
title Shuttle Desk
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" %*
echo.
echo Shuttle Desk has stopped. Press any key to close this window.
pause >nul
