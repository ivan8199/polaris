@echo off
rem Run the reader on this computer. Keep this window open while reading.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js from https://nodejs.org first. & pause & exit /b 1)
start "" http://localhost:8080
node tools\serve.mjs
pause
