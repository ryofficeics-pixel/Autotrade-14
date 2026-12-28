@echo off
rem Makes this folder identical to the main branch on GitHub. Files Git does not track stay: data, .env.local.
title Autotrade 14 - sync from GitHub
rem Runs from a copy: Windows locks a running file, and Git may have to replace this one.
rem No quoted arguments after start: Windows strips the outer quotes and a path with a space breaks.
if /i not "%~n0"=="autotrade-14-sync" (
  copy /y "%~f0" "%TEMP%\autotrade-14-sync.bat" >nul
  set "AT14_DIR=%~dp0."
  set "AT14_FILE=%~nx0"
  cd /d "%TEMP%"
  start "" cmd /c .\autotrade-14-sync.bat
  exit /b
)
cd /d "%AT14_DIR%"
if errorlevel 1 exit /b 1
rem A folder copied from another computer has another owner, which Git refuses by default.
set GIT_CONFIG_COUNT=1
set GIT_CONFIG_KEY_0=safe.directory
set GIT_CONFIG_VALUE_0=*
git --version >nul 2>nul
if errorlevel 1 (
  echo Git is missing. Install it from https://git-scm.com/download/win and run this file again.
  pause
  exit /b 1
)
rem Never unpack the project into a folder such as Downloads.
set OTHER=
if not exist .git if not exist start.bat for /f "delims=" %%F in ('dir /b /a') do if /i not "%%F"=="%AT14_FILE%" if /i not "%%F"=="data" if /i not "%%F"==".env.local" if /i not "%%F"=="desktop.ini" set OTHER=1
if defined OTHER (
  echo This folder has other files in it. Put this file in an empty folder and run it there.
  pause
  exit /b 1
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
git fetch origin main
if not errorlevel 1 git checkout -q -f -B main origin/main
if errorlevel 1 (
  echo.
  echo Sync failed. The messages above say why.
) else (
  echo.
  echo Done. This folder now matches GitHub. Run start.bat to start or restart the app.
)
pause
