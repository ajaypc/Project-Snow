#!/usr/bin/env bash
# Types, lint and unit tests at the same time. Exits with an error if any of them fails.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1
logs="$(mktemp -d)"
npm run typecheck >"$logs/types" 2>&1 & types=$!
npm run lint >"$logs/lint" 2>&1 & lint=$!
npm test >"$logs/tests" 2>&1 & tests=$!

failed=0
report() {
  if wait "$2"; then echo "$1: passed"; else failed=1; echo "$1: FAILED"; tail -40 "$logs/$1"; fi
}
report types "$types"
report lint "$lint"
report tests "$tests"
grep -E "^ *(Test Files|Tests) " "$logs/tests"
echo "Full output: $logs"
exit "$failed"
