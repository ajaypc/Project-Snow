#!/usr/bin/env bash
# Runs database tests on the local database, one file at a time (they clash when run together).
# Usage: db-test.sh [part of a file name]
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1
db=supabase_db_TouseOS
if ! docker exec "$db" true 2>/dev/null; then echo "The local database isn't running. Start it with: supabase start" >&2; exit 1; fi

failed=0; ran=0
for file in supabase/tests/database/*"${1:-}"*.test.sql; do
  [ -f "$file" ] || continue
  ran=$((ran + 1))
  out="$( (echo "create schema if not exists extensions; create extension if not exists pgtap with schema extensions; set search_path = public, extensions;"; cat "$file") \
    | docker exec -i "$db" psql -U postgres -At 2>&1)"
  ok="$(grep -cE '^ *ok ' <<<"$out")"
  bad="$(grep -E '^ *not ok|ERROR|^# Looks like' <<<"$out")"
  echo "$(basename "$file" .test.sql): $ok passed"
  if [ -n "$bad" ] || [ "$ok" -eq 0 ]; then
    failed=1
    echo "  FAILED"
    grep -E '^ *not ok|ERROR|^#' <<<"$out" | head -20 | sed 's/^/  /'
  fi
done
if [ "$ran" -eq 0 ]; then echo "No test file matches '${1:-}'" >&2; exit 1; fi
exit "$failed"
