#!/usr/bin/env bash
# Start backend (FastAPI on :8000) and frontend (Vite on :5173) for development.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x backend/.venv/bin/uvicorn ]; then
  echo "Backend venv missing. See README.md → Setup." >&2
  exit 1
fi
[ -d frontend/node_modules ] || (cd frontend && npm install)

backend/.venv/bin/uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload --reload-dir backend/app &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT
cd frontend && npm run dev
