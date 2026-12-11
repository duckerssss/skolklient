#!/usr/bin/env bash
# Startar skolklienten på http://127.0.0.1:8765
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8765}"
(sleep 1.5 && xdg-open "http://127.0.0.1:$PORT" >/dev/null 2>&1 || true) &
exec uv run uvicorn app.server:app --host 127.0.0.1 --port "$PORT"
