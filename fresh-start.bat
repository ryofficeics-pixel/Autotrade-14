@echo off
rem From nothing to a running app: installs Git and Node.js if missing, downloads main from GitHub, starts with new accounts.
rem Needs no other file. Old trading history is set aside as data-old-..., never deleted. To update and keep history use sync.bat.
title Autotrade 14 - fresh start
rem Runs from a copy: Windows locks a running file, and Git may have to replace this one.
rem No quoted arguments after start: Windows strips the outer quotes and a path with a space breaks.
if /i not "%~n0"=="autotrade-14-fresh" (
  copy /y "%~f0" "%TEMP%\autotrade-14-fresh.bat" >nul
  set "AT14_DIR=%~dp0."
  set "AT14_FILE=%~nx0"
  cd /d "%TEMP%"
  start "" cmd /c .\autotrade-14-fresh.bat
  exit /b
)
cd /d "%AT14_DIR%"
if errorlevel 1 exit /b 1
rem Where the installers put them: this window does not see a changed PATH.
set "PATH=%PATH%;%ProgramFiles%\Git\cmd;%LOCALAPPDATA%\Programs\Git\cmd;%ProgramFiles%\nodejs"
rem A folder copied from another computer has another owner, which Git refuses by default.
set GIT_CONFIG_COUNT=1
set GIT_CONFIG_KEY_0=safe.directory
set GIT_CONFIG_VALUE_0=*

git --version >nul 2>nul
if errorlevel 1 (
  echo Installing Git. Click Yes if Windows asks for permission.
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
)
git --version >nul 2>nul
if errorlevel 1 (
  echo Git could not be installed. Install it from https://git-scm.com/download/win and run this file again.
  pause
  exit /b 1
)
set "NODE_OK=const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||a===22&&b>12?0:1)"
node -e "%NODE_OK%" >nul 2>nul
if errorlevel 1 (
  echo Installing Node.js. Click Yes if Windows asks for permission.
  winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
)
node -e "%NODE_OK%" >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer could not be installed. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

rem In a folder with other files, such as Downloads, the app gets its own subfolder.
set OTHER=
if not exist .git if not exist scripts\start-local.mjs for /f "delims=" %%F in ('dir /b /a') do if /i not "%%F"=="%AT14_FILE%" if /i not "%%F"=="sync.bat" if /i not "%%F"=="data" if /i not "%%F"==".env.local" if /i not "%%F"=="desktop.ini" set OTHER=1
if defined OTHER (
  if not exist Autotrade-14 mkdir Autotrade-14
  cd Autotrade-14
)
if not exist .git git init -q -b main
set ORIGIN=
for /f "delims=" %%U in ('git config --local --get remote.origin.url') do set "ORIGIN=%%U"
if not defined ORIGIN git remote add origin https://github.com/ryofficeics-pixel/Autotrade-14.git
if not defined ORIGIN set "ORIGIN=autotrade-14"
if /i "%ORIGIN:autotrade-14=%"=="%ORIGIN%" (
  echo This folder belongs to another project. Nothing was changed.
  pause
  exit /b 1
)
echo Downloading the app from GitHub
git fetch origin main
if not errorlevel 1 git checkout -q -f -B main origin/main
if errorlevel 1 (
  echo.
  echo Download failed. The messages above say why.
  pause
  exit /b 1
)
set "OLD=data-old-%RANDOM%%RANDOM%"
if exist data ren data %OLD%
if exist data (
  echo.
  echo The app is still running in this folder. Close its window with Ctrl+C and run this file again.
  pause
  exit /b 1
)
if exist %OLD% echo The old trading history is now in the folder %OLD%.
rem Both are made again by the first start.
if exist node_modules rmdir /s /q node_modules
if exist .next rmdir /s /q .next
node scripts\start-local.mjs
pause
