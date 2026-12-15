@echo off
pushd "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
echo Starting Bazi Widget (dev mode)... Close this window to exit.
call npm run tauri dev
if errorlevel 1 (
  echo.
  echo Launch failed. Press any key to close...
  pause >nul
)
popd
