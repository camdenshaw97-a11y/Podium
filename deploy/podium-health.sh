#!/bin/bash
# Health check for the Podium connector. Run every 5 minutes by podium-health.timer.
# Only ever restarts podium-connector. Never touches cloudflared, networking,
# the relay or WhatsApp. This script contains no secrets.
set -u
STATE=/run/podium-health.fails
HC_PODIUM_URL=""
[ -r /etc/podium-health.env ] && . /etc/podium-health.env
# ping_hc "" for success, ping_hc /fail "reason" for a failure with a short note.
ping_hc() {
  [ -n "$HC_PODIUM_URL" ] || return 0
  curl -fsS -m 10 --retry 2 -o /dev/null ${2:+--data-raw "$2"} "$HC_PODIUM_URL$1" 2>/dev/null || true
}
# True if either of two independent addresses answers on port 443 within 3 s.
internet_up() {
  curl -s -m 3 -o /dev/null "https://1.1.1.1/" || curl -s -m 3 -o /dev/null "https://8.8.8.8/"
}

body=$(curl -s -m 5 -w '\n%{http_code}' http://127.0.0.1:8780/health || true)
local_code=${body##*$'\n'}
if [ "$local_code" != 200 ]; then
  fails=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 ))
  echo "$fails" > "$STATE"
  echo "local /health returned '$local_code' (failure $fails in a row)"
  if [ "$fails" -ge 2 ]; then
    echo "restarting podium-connector"
    ping_hc /fail "Podium connector not answering; restarted"
    systemctl restart podium-connector
    echo 0 > "$STATE"
  fi
  exit 0
fi
echo 0 > "$STATE"

case "$body" in
  *'"signIn":"needed"'*)
    # A restart cannot fix this: someone has to sign in to Podium again.
    echo "Podium sign-in needed; sending /fail, restarting nothing"
    ping_hc /fail "Podium sign-in needed"
    exit 0
    ;;
esac

if ! internet_up; then
  echo "local ok, internet unreachable; public check skipped, no ping sent"
  exit 0
fi
public_code=$(curl -s -m 20 --doh-url https://1.1.1.1/dns-query -o /dev/null -w '%{http_code}' https://podium.cam-pi.com/health || true)
if [ "$public_code" = 200 ]; then
  ping_hc ""
else
  echo "local ok, public /health returned '$public_code'; no ping sent"
fi
