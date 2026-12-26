#!/bin/sh
# Fetches what Labyrinth caught since the last time and adds it to a log that
# Wazuh reads, one JSON object per line. It only ever asks; nothing has to be
# opened to the internet where it runs. Needs curl. Run it from cron:
#
#   */5 * * * * root /usr/local/bin/labyrinth-feed.sh
#
# /etc/labyrinth-feed.conf holds two lines, readable by root alone (chmod 600):
#
#   URL=https://labyrinth.example.com/feed
#   KEY=the value of the secret LABYRINTH_FEED_KEY
set -eu
CONF=${LABYRINTH_FEED_CONF:-/etc/labyrinth-feed.conf}
LOG=${LABYRINTH_FEED_LOG:-/var/log/labyrinth.json}
STATE=${LABYRINTH_FEED_STATE:-/var/lib/labyrinth-feed}
URL=$(sed -n 's/^URL=//p' "$CONF" | tr -d '\r')
KEY=$(sed -n 's/^KEY=//p' "$CONF" | tr -d '\r')
umask 027
mkdir -p "$STATE"

# One at a time. A lock older than an hour was left behind by a crash.
find "$STATE" -maxdepth 1 -name lock -mmin +60 -exec rmdir {} \; 2>/dev/null || true
mkdir "$STATE/lock" 2>/dev/null || exit 0
trap 'rm -f "$STATE/body" "$STATE/head"; rmdir "$STATE/lock"' EXIT

# Start a new file at 20 MB; Wazuh follows. One old one is kept.
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 20000000 ]; then mv "$LOG" "$LOG.1"; fi

rounds=0
while [ "$rounds" -lt 20 ]; do
  rounds=$((rounds + 1))
  since=$(cat "$STATE/next" 2>/dev/null || echo 0)
  # The key goes in through curl's standard input, where no list of running
  # programs shows it.
  code=$(printf 'header = "Authorization: Bearer %s"\n' "$KEY" |
    curl -sS -K - -m 60 --proto '=https' -D "$STATE/head" -o "$STATE/body" -w '%{http_code}' "$URL?what=events&since=$since") || code=000
  next=$(tr -d '\r' < "$STATE/head" | sed -n 's/^x-labyrinth-next: \([0-9][0-9]*\)$/\1/p')
  if [ "$code" != 200 ] || [ -z "$next" ]; then
    echo "labyrinth-feed: no events (answer $code). Is the key right, and the feed switched on?" >&2
    exit 1
  fi
  cat "$STATE/body" >> "$LOG"
  echo "$next" > "$STATE/next"
  tr -d '\r' < "$STATE/head" | grep -q '^x-labyrinth-more: 1$' || break
done
