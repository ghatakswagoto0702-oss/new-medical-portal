#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
fi

if pgrep -f "$DIR/.venv/bin/python app.py" >/dev/null 2>&1; then
  echo "Flask server is already running on http://localhost:8000"
  exit 0
fi

nohup .venv/bin/python app.py > "$DIR/server.log" 2>&1 &
sleep 1
echo "Flask server started on http://localhost:8000 (log: $DIR/server.log)"
