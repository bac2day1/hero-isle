@echo off
setlocal
cd /d "%~dp0"
echo.
echo  ============================================================
echo    HERO ISLE  ·  Dedicated 120 Hz LAN Game Server
echo  ============================================================
echo.
for /f "tokens=2 delims=:" %%A in ('ipconfig ^| findstr /R /C:"IPv4 Address"') do (
  for /f "tokens=* delims= " %%B in ("%%A") do (
    echo    Friends on Wi-Fi / LAN open:  http://%%B:8095/play.html
  )
)
echo    Play on this PC:              http://localhost:8095/play.html
echo    Dashboards ^& SFX Studio:      http://localhost:8095/
echo.
echo  Press Ctrl+C to stop the server.
echo.
set HOST=0.0.0.0
set PORT=8095
set NET_MODE=lan
node server\serve.mjs
