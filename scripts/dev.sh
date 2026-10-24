#!/usr/bin/env bash
# Start the API (port 8000) and the web app (port 5173) together. Ctrl-C stops both.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ ! -x "$ROOT/backend/.venv/bin/uvicorn" ] || [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "Dependencies missing - run 'make setup' first." >&2
  exit 1
fi

cleanup() { kill 0 2>/dev/null || true; }
trap cleanup EXIT INT TERM

(cd "$ROOT/backend" && .venv/bin/uvicorn app.main:app --port 8000 --reload) &
(cd "$ROOT/frontend" && npx vite --port 5173) &

echo ""
echo "  API  http://localhost:8000/api/health   (docs: http://localhost:8000/docs)"
echo "  App  http://localhost:5173"
echo ""
wait
