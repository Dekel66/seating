#!/bin/sh
# 🧪 מריצים לפני כל עדכון. אם משהו נכשל — לא מעלים לאוויר.
cd "$(dirname "$0")/.." || exit 1
node scripts/check-protected.mjs || exit 1
pkill -f "tests/mock-server.mjs" 2>/dev/null; (node tests/mock-server.mjs > /tmp/mock-test.log 2>&1 &); sleep 2
python3 tests/regression.py; r=$?
pkill -f "tests/mock-server.mjs" 2>/dev/null
exit $r
