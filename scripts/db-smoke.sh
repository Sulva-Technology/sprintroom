#!/usr/bin/env bash
# Build the schema from supabase/migrations on a PLAIN Postgres 16 and run the SQL behaviour tests.
#
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/db-smoke.sh
#
# The target database must be EMPTY and the user a superuser (it creates roles). Needs only `psql`.
# Exits non-zero on the first migration or test failure. See docs/fresh-database.md for why a baseline
# step is injected after migration 0002.
set -euo pipefail

: "${DATABASE_URL:?set DATABASE_URL to an empty Postgres 16 database}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }

echo "==> bootstrap (Supabase stand-ins)"
run -f "$ROOT/supabase/ci/bootstrap.sql" >/dev/null

echo "==> migrations"
count=0
for f in $(cd "$ROOT/supabase/migrations" && LC_ALL=C ls *.sql | LC_ALL=C sort); do
  # pg_net is a Supabase-only extension; bootstrap provides a net.http_post stub instead.
  if ! sed 's/CREATE EXTENSION IF NOT EXISTS pg_net;/-- pg_net stubbed/' "$ROOT/supabase/migrations/$f" | run -1 -f - >/dev/null; then
    echo "MIGRATION FAILED: $f" >&2
    exit 1
  fi
  count=$((count + 1))
  # Objects the live database had before the migration folder existed (nothing in migrations creates them).
  if [[ "$f" == 0002_* ]]; then run -f "$ROOT/supabase/ci/baseline.sql" >/dev/null; fi
done
echo "    applied $count migrations"

echo "==> SQL behaviour tests"
shopt -s nullglob
tests=("$ROOT"/__tests__/rls/sql/*.sql)
for t in "${tests[@]}"; do
  echo "--- $(basename "$t")"
  # ON_ERROR_STOP makes psql exit non-zero on the first failing expectation.
  if ! out=$(run -f "$t" 2>&1); then
    echo "$out" | grep -E "ERROR|FAIL" >&2 || echo "$out" >&2
    echo "SQL TEST FAILED: $t" >&2
    exit 1
  fi
  # sed, not grep: a passing test that prints no notice must not end the run.
  echo "$out" | sed -n '/NOTICE/{s/^psql:[^ ]* //;s/^NOTICE:  //;p;}'
done
echo "==> OK ($count migrations, ${#tests[@]} SQL test file(s))"
