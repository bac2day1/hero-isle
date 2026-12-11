#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo ""
echo "  ============================================================"
echo "    HERO ISLE  ·  Dedicated 120 Hz LAN Game Server"
echo "  ============================================================"
echo ""
node -e "const os=require('os');for(const n of Object.values(os.networkInterfaces()).flat())if(n&&n.family==='IPv4'&&!n.internal)console.log('    Friends on Wi-Fi / LAN open:  http://'+n.address+':8095/play.html');"
echo "    Play on this PC:              http://localhost:8095/play.html"
echo "    Dashboards & SFX Studio:      http://localhost:8095/"
echo "    Auto-Update: checks GitHub every 1 min while idle (AUTO_UPDATE=0 to disable)."
echo ""
HOST="${HOST:-0.0.0.0}" PORT="${PORT:-8095}" NET_MODE="${NET_MODE:-lan}" exec node server/launcher.mjs
