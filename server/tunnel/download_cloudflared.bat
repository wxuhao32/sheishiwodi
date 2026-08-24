@echo off
title Undercover - Download cloudflared
cd /d "%~dp0"
echo ==================================================
echo   Downloading cloudflared.exe (about 60 MB)
echo   from GitHub Releases (one-time setup)
echo ==================================================
echo.
if exist "cloudflared.exe" (
  echo cloudflared.exe already exists. Skip download.
  cloudflared.exe version
  pause
  exit /b 0
)
powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'cloudflared.exe'"
if errorlevel 1 goto :err
if not exist "cloudflared.exe" goto :err
echo.
echo Download OK. Version:
cloudflared.exe version
echo.
echo Done. cloudflared.exe saved to server\tunnel\
pause
exit /b 0
:err
echo.
echo [ERROR] Download failed. Please download manually:
echo https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
echo Rename it to cloudflared.exe and put it into server\tunnel\
pause
exit /b 1
