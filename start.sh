#!/usr/bin/env sh
# Starts AI Pulse and opens it in your browser (macOS / Linux).
cd "$(dirname "$0")"
( sleep 1; (command -v open >/dev/null && open http://localhost:8787) || (command -v xdg-open >/dev/null && xdg-open http://localhost:8787) ) >/dev/null 2>&1 &
exec python3 server.py
