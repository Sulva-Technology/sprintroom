# Building a fresh database from `supabase/migrations`

**Short version:** the migration folder cannot, on its own, build a database from empty. Six objects
that the live database already had are assumed by the first migrations but are created by none of them.
`scripts/db-smoke.sh` supplies those six (in `supabase/ci/baseline.sql`) and then applies all migrations
in order — that is what CI runs.

## What is missing

Found by applying every migration to an empty Postgres 16 (`scripts/db-smoke.sh`, with the baseline
step removed. With only `profiles` supplied, 12 of the 38 migrations that existed at the time failed (with none
of the six supplied, `0004` fails first and the cascade is at least as large):

| Missing object | First needed by | Why |
|---|---|---|
| `public.profiles` | `0004_production_schema.sql` | enables RLS and adds policies on it; only the stale `schema.sql` creates it |
| `public.workspace_invites` | `0004` / `0006` | policies are created on it; the table is only created later, in `20260504000002` |
| enum `public.task_status` | `20260505072722_add_recurring_tasks.sql` | column type; only the stale `schema.sql` creates it |
| `is_workspace_member(uuid)` | `0004` | used in policies; `0006` drops and recreates it, so an older copy must already exist |
| `is_workspace_admin(uuid)` | `0004` | same |
| `is_workspace_owner(uuid)` | `0004` | same |

Everything else cascades from those: a failed migration rolls back, so the later ones that need its
tables/functions fail too.

## Why it matters

* A new Supabase project, a new developer machine, or `supabase db reset` cannot rebuild the schema
  from the repo. (Not verifiable here without Docker; this is what a plain-Postgres run shows.)
* `npm run test:rls` needs a running stack built from these migrations.
* CI's `supabase db lint` does not start a database, so it never noticed.

## What was and was not changed

Migrations that have been applied are never edited, so the history was **not** rewritten. The CI job
injects the baseline right after `0002_*` instead. A real fix needs a decision from whoever owns
production, because it changes migration ordering:

1. **Squash baseline (recommended):** capture today's production schema as one baseline migration and
   mark the older files as already applied (`supabase migration repair`). Cleanest; one-time effort.
2. **Prepend an idempotent prerequisite migration** (`CREATE ... IF NOT EXISTS` for the six objects).
   No-op on production, but it sorts before already-applied versions, so existing environments need
   `supabase db push --include-all`. Check how your CLI version orders versions before choosing a name.

Until one of those lands, a fresh database needs `supabase/ci/baseline.sql` applied after `0002`.

## Running it locally

```bash
docker run --rm -d --name pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres bash scripts/db-smoke.sh
```
