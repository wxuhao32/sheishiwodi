@echo off
title Undercover Online Server (Server + Tunnel)
cd /d "%~dp0"
setlocal

echo ==================================================
echo   Who-Is-Undercover  -  One-Click Online Server
echo   Step 1: Local server  [FastAPI 127.0.0.1:8000]
echo   Step 2: Public tunnel [Cloudflare]
echo ==================================================
echo.

rem ---------- 1. Check Python ----------
where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python not found in PATH.
  echo         Install Python 3.10+ and check "Add python.exe to PATH".
  pause
  exit /b 1
)

rem ---------- 2. Create venv if missing ----------
if exist ".venv\Scripts\python.exe" (
  echo [1/5] Virtual environment: OK
) else (
  echo [1/5] Creating virtual environment ...
  python -m venv .venv
  if errorlevel 1 goto :err
)

rem ---------- 3. Install dependencies ----------
echo [2/5] Installing / checking dependencies ...
".venv\Scripts\python.exe" -m pip install -q -r requirements.txt
if errorlevel 1 goto :err

rem ---------- 4. Init SQLite ----------
echo [3/5] Initializing SQLite database ...
".venv\Scripts\python.exe" -c "import db; db.init_db(); print('       database ready')"
if errorlevel 1 goto :err

rem ---------- 5. cloudflared ----------
echo [4/5] Checking cloudflared ...
if exist "tunnel\cloudflared.exe" (
  echo       cloudflared.exe: OK
) else (
  echo       cloudflared.exe missing. Trying to download ...
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; try { Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'tunnel\cloudflared.exe' } catch { exit 1 }"
  if exist "tunnel\cloudflared.exe" (
    echo       download OK
  ) else (
    echo       download FAILED. Server will run LOCAL-ONLY.
    echo       Run server\tunnel\download_cloudflared.bat later.
  )
)

rem ---------- 6. Start local server (new window) ----------
echo [5/5] Starting services ...
netstat -ano | findstr ":8000" | findstr "LISTENING" >nul 2>&1
if %errorlevel%==0 (
  echo       local server already running [port 8000], reuse it
) else (
  start "Undercover-Server" cmd /k ".venv\Scripts\python.exe run.py"
  echo       local server started in a NEW window, waiting ...
  timeout /t 4 /nobreak >nul
)

if not exist "tunnel\cloudflared.exe" (
  echo.
  echo ==================================================
  echo   LOCAL ONLY MODE
  echo   Local : http://127.0.0.1:8000
  echo   LAN   : http://YOUR-PC-LAN-IP:8000
  echo   Get cloudflared.exe then restart for public URL.
  echo ==================================================
  echo.
  pause
  exit /b 0
)

rem ---------- 7. Public tunnel (this window, foreground) ----------
echo.
echo   NOTE: TURN OFF VPN / Clash BEFORE this step !
echo         VPN TUN mode blocks the tunnel data channel (530 error).
echo         Keep VPN off while friends are playing.
echo.
echo   Starting public tunnel, first run takes 10~30 seconds ...
echo   When ready, the PUBLIC URL is COPIED to clipboard.
echo   Paste it into App:  Profile -^> Online Server
echo   Keep this window OPEN to keep the tunnel alive.
echo.
".venv\Scripts\python.exe" tunnel\start_tunnel.py --quiet
if errorlevel 1 (
  echo.
  echo   [HINT] Tunnel did not start. Check:
  echo     1. Internet connection
  echo     2. Local server window is running
  echo     3. Restart this script
)
pause
exit /b 0

:err
echo.
echo [ERROR] Startup failed. Check messages above.
pause
exit /b 1
