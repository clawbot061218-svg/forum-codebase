#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/node/.openclaw/workspace/invite-forum"
LOG_FILE="/tmp/invite-forum.log"
HEALTH_URL="http://127.0.0.1:3000/forum/api/health"

start_forum() {
  cd "$APP_DIR"
  if npm run | grep -qE '^  dev'; then
    nohup npm run dev >> "$LOG_FILE" 2>&1 &
  else
    nohup npm start >> "$LOG_FILE" 2>&1 &
  fi
}

while true; do
  if ! curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1; then
    start_forum
    sleep 6
  fi
  sleep 20
done
