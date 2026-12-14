#!/usr/bin/env bash
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

pkill -f "cloudflared tunnel --url http://localhost:8000" >/dev/null 2>&1 || true
pkill -f "$DIR/.venv/bin/python app.py" >/dev/null 2>&1 || true

if command -v fuser >/dev/null 2>&1; then
  fuser -k 8000/tcp >/dev/null 2>&1 || true
fi

echo "Flask server and Cloudflare tunnel stopped."
