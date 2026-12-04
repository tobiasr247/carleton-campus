#!/usr/bin/env bash
# Headless screenshot of the game. Needs the dev server on :8173 (python -I tools/serve.py).
# Usage: bash tools/shot.sh <shotName|custom|none> [extra query, e.g. "cam=x,y,z,lx,ly,lz"] [outfile]
# Shot names are in src/main.js SHOTS. Output: docs/shots/<name>.png (1280x720).
# WebGL via SwiftShader (slow). Shots are SERIALISED with a lock (many agents share one machine) and each
# Chrome run is killed after 120 s, so a hung render can't block everyone.
cd "$(dirname "$0")/.." || exit 1
NAME="${1:-overview}"; EXTRA="${2:-}"; OUT="${3:-docs/shots/$NAME.png}"
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
[ -x "$CHROME" ] || CHROME="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
URL="http://localhost:8173/?shot=$NAME${EXTRA:+&$EXTRA}"
WINOUT="$(cygpath -w "$PWD/$OUT")"
PROFILE="$(cygpath -w "${TEMP:-/tmp}/campus-shot-$$")"

LOCK="${TEMP:-/tmp}/campus-shot.lock"
waited=0
until mkdir "$LOCK" 2>/dev/null; do
  # stale lock (holder died) after 240 s
  if [ -d "$LOCK" ] && [ $(( $(date +%s) - $(stat -c %Y "$LOCK" 2>/dev/null || date +%s) )) -gt 240 ]; then rmdir "$LOCK" 2>/dev/null; continue; fi
  sleep 3; waited=$((waited + 3))
  [ $waited -gt 900 ] && { echo "shot.sh: gave up waiting for the screenshot lock" >&2; exit 2; }
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

timeout -k 5 120 "$CHROME" --headless=new --disable-gpu-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader \
  --user-data-dir="$PROFILE" --hide-scrollbars --window-size=1280,720 --virtual-time-budget=60000 \
  --run-all-compositor-stages-before-draw --screenshot="$WINOUT" "$URL" 2>/dev/null
[ $? -eq 124 ] && echo "shot.sh: Chrome timed out after 120 s" >&2
ls -la "$OUT"
