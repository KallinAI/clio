#!/usr/bin/env bash
# Prints the newest login code from the server log.
# Codes are normally emailed. One is printed to the log only when the email could not be sent,
# so this is the way in when the mail service is down. Those for a test account are never emailed.
set -euo pipefail
ssh "${LOG_HOST:-media-server}" 'cd ~/clio && docker compose logs --no-log-prefix --since 10m app 2>&1' \
  | grep -o 'Your login code is [0-9]*' | tail -1 \
  || { echo "No code in the server log from the last 10 minutes. It was emailed, or none was asked for."; exit 1; }
