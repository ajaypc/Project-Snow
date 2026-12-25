#!/bin/bash
# Adds the 49 test logins to the stage database, or changes their password.
# Asks for the password without showing it and reads the stage project's secret
# key from the Supabase tool, so neither is saved or printed.
set -euo pipefail
cd "$(dirname "$0")/.."
REF=$(node -e 'import("./scripts/seed-test-chapter.mjs").then((m) => console.log(m.STAGE_PROJECT_REF))')

read -rsp "Choose a password for the test logins (12 or more characters): " PASSWORD; echo
[ ${#PASSWORD} -ge 12 ] || { echo "That is too short. Nothing was changed."; exit 1; }
read -rsp "Type it again: " AGAIN; echo
[ "$PASSWORD" = "$AGAIN" ] || { echo "Those don't match. Nothing was changed."; exit 1; }

KEY=$(supabase projects api-keys --project-ref "$REF" --reveal --output-format json 2>/dev/null </dev/null | node -e '
  const found = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const list = Array.isArray(found) ? found : Object.values(found).find(Array.isArray);
  process.stdout.write(list.find((k) => k.type === "secret").api_key);') ||
  { echo "Could not read the stage key. Run: supabase login"; exit 1; }

SUPABASE_SERVICE_ROLE_KEY="$KEY" SEED_TEST_PASSWORD="$PASSWORD" node scripts/seed-test-chapter.mjs --stage
