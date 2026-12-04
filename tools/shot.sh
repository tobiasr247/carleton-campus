#!/usr/bin/env bash
# Headless screenshot of the game. Needs the dev server on :8173 (python -m http.server 8173).
# Usage: bash tools/shot.sh <shotName|custom> [extra query, e.g. "at=10,20"] [outfile]
# Shot names are in src/main.js SHOTS (overview, quad, dunton, library, east, north).
# Output: docs/shots/<name>.png  (1280x720). WebGL via SwiftShader, so it's slow (~20-60 s) but works.
cd "$(dirname "$0")/.." || exit 1
NAME="${1:-overview}"; EXTRA="${2:-}"; OUT="${3:-docs/shots/$NAME.png}"
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
[ -x "$CHROME" ] || CHROME="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
URL="http://localhost:8173/?shot=$NAME${EXTRA:+&$EXTRA}"
WINOUT="$(cygpath -w "$PWD/$OUT")"
PROFILE="$(cygpath -w "${TEMP:-/tmp}/campus-shot-$$")"
"$CHROME" --headless=new --disable-gpu-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader \
  --user-data-dir="$PROFILE" --hide-scrollbars --window-size=1280,720 --virtual-time-budget=60000 \
  --run-all-compositor-stages-before-draw --screenshot="$WINOUT" "$URL" 2>/dev/null
ls -la "$OUT"
