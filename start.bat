@echo off
title Autotrade 14 (PAPER)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node scripts\start-local.mjs
pause
exit /b
:nonode
echo Node.js is missing. Install Node 22 LTS or newer from https://nodejs.org and run this file again.
pause
