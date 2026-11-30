@echo off
rem Choose the username and password and (re)build the encrypted library.
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js from https://nodejs.org first. & pause & exit /b 1)
node tools\build.mjs
pause
