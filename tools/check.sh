#!/usr/bin/env bash
# Real ES-module syntax check of every source file (plain `node --check x.js` can pass broken modules).
cd "$(dirname "$0")/.." || exit 1; bad=0
for f in src/*.js src/landmarks/*.js tools/perf.js; do node --input-type=module --check < "$f" 2>/tmp/chk || { echo "BAD $f"; head -5 /tmp/chk; bad=1; }; done
[ $bad = 0 ] && echo "all files OK"; exit $bad
