-- Behavioural checks for 20261209100000_subtasks_dependencies.sql, run as real roles under RLS.
--
-- Needs a database with every migration applied (e.g. after `supabase db reset`):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f __tests__/rls/sql/subtasks-dependencies.sql
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA tt;
GRANT USAGE ON SCHEMA tt TO authenticated;

CREATE FUNCTION tt.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION tt.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE 'RESET ROLE';
END $$;

CREATE FUNCTION tt.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    failed := true; msg := SQLERRM;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern;
  END IF;
  IF msg !~* pattern THEN
    RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern;
  END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION tt.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM;
END $$;

CREATE FUNCTION tt.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want;
  END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner, member, viewer. Workspace X: outsider (owner).
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@t.test');

-- A trigger enrols the workspace's created_by as its owner, so set it explicitly (auth.uid() is null here).
INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2', 'X', '00000000-0000-0000-0000-0000000000a4');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'viewer');

INSERT INTO public.projects (id, workspace_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P1'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', 'P2'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'PX');

-- tasks: A,B,C,D in P1; E in P2; Z in the other workspace.
INSERT INTO public.tasks (id, project_id, title, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'A', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'B', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c1', 'C', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c1', 'D', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000c2', 'E', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000c3', 'Z', '00000000-0000-0000-0000-0000000000a4');

-- ================================================================= SUBTASKS
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a2');  -- member

SELECT tt.expect_ok('S1 member creates a subtask under a task in the same project',
  $$INSERT INTO public.tasks (id, project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'A.1')$$);

SELECT tt.expect_error('S2 subtask in a different project than its parent is rejected',
  $$INSERT INTO public.tasks (project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', 'wrong project')$$,
  'same project');

SELECT tt.expect_error('S3 a subtask cannot have its own subtasks (depth is capped at one level)',
  $$INSERT INTO public.tasks (project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000e1', 'A.1.1')$$,
  'own subtasks');

SELECT tt.expect_error('S4 a task cannot be its own parent',
  $$UPDATE public.tasks SET parent_id = id WHERE id = '00000000-0000-0000-0000-0000000000d2'$$,
  'own parent');

SELECT tt.expect_error('S5 a task that already has subtasks cannot become a subtask',
  $$UPDATE public.tasks SET parent_id = '00000000-0000-0000-0000-0000000000d2' WHERE id = '00000000-0000-0000-0000-0000000000d1'$$,
  'has subtasks');

SELECT tt.expect_error('S5b a non-existent parent is rejected',
  $$INSERT INTO public.tasks (project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000ffff', 'orphan')$$,
  'Parent task not found');

SELECT tt.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT tt.expect_error('S6 viewer cannot create a subtask (existing tasks RLS applies)',
  $$INSERT INTO public.tasks (project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'viewer sub')$$,
  'row-level security|violates');

SELECT tt.as_user('00000000-0000-0000-0000-0000000000a4');  -- outsider (other workspace)
SELECT tt.expect_error('S7 outsider cannot attach a subtask to another workspace''s task',
  $$INSERT INTO public.tasks (project_id, parent_id, title)
    VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d1', 'cross-tenant')$$,
  'Parent task not found|same project|row-level security');

-- ================================================================= DEPENDENCIES
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a2');  -- member

SELECT tt.expect_ok('D1 member adds "A is blocked by B"',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2')$$);

SELECT tt.expect_count('D1b workspace_id was derived from the task',
  $$SELECT 1 FROM public.task_dependencies WHERE task_id = '00000000-0000-0000-0000-0000000000d1'
      AND workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 1);

SELECT tt.expect_ok('D1c a client-supplied workspace_id is overwritten, not trusted',
  $$INSERT INTO public.task_dependencies (workspace_id, task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d2')$$);
SELECT tt.expect_count('D1d ...and the stored row carries the task''s real workspace',
  $$SELECT 1 FROM public.task_dependencies WHERE task_id = '00000000-0000-0000-0000-0000000000d4'
      AND workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 1);

SELECT tt.expect_error('D2 duplicate edge is rejected',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2')$$,
  'duplicate key|unique');

SELECT tt.expect_error('D3 a task cannot depend on itself',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d3')$$,
  'cannot depend on itself');

SELECT tt.expect_error('D4 direct loop (B blocked by A while A is blocked by B) is rejected',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1')$$,
  'loop');

SELECT tt.expect_ok('D5a chain: B is blocked by C',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d3')$$);
SELECT tt.expect_error('D5b transitive loop (C blocked by A closes A→B→C→A) is rejected',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000d1')$$,
  'loop');
SELECT tt.expect_ok('D5c a diamond (no loop) is still allowed: D is blocked by C too',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d3')$$);

SELECT tt.expect_ok('D6 dependencies may cross projects inside one workspace (E in P2)',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000d1')$$);

-- viewer
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a3');
-- (D blocked by E is a valid, loop-free edge, so only RLS can reject it.)
SELECT tt.expect_error('D7 viewer cannot add a dependency',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d5')$$,
  'row-level security|violates');
SELECT tt.expect_count('D8 viewer can read the workspace''s dependencies', $$SELECT 1 FROM public.task_dependencies$$, 5);
SELECT tt.expect_ok('D9a viewer DELETE is a silent no-op under RLS',
  $$DELETE FROM public.task_dependencies$$);

SELECT tt.as_admin();
SELECT tt.expect_count('D9b ...and removed nothing', $$SELECT 1 FROM public.task_dependencies$$, 5);

-- outsider
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a4');
SELECT tt.expect_count('D10 outsider sees none of workspace W''s dependencies', $$SELECT 1 FROM public.task_dependencies$$, 0);
SELECT tt.expect_error('D11 outsider cannot make their task depend on W''s task',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000d1')$$,
  'Prerequisite task not found|row-level security');

SELECT tt.as_admin();
SELECT tt.expect_error('D12 even bypassing RLS, a cross-workspace edge is rejected',
  $$INSERT INTO public.task_dependencies (task_id, depends_on_id)
    VALUES ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000d1')$$,
  'same workspace');

-- member: update is denied (no UPDATE policy), delete works
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT tt.expect_ok('D13a member UPDATE of an edge matches no rows (no UPDATE policy)',
  $$UPDATE public.task_dependencies SET depends_on_id = '00000000-0000-0000-0000-0000000000d4'
      WHERE task_id = '00000000-0000-0000-0000-0000000000d1'$$);
SELECT tt.expect_count('D13b ...the edge is unchanged',
  $$SELECT 1 FROM public.task_dependencies WHERE task_id = '00000000-0000-0000-0000-0000000000d1'
      AND depends_on_id = '00000000-0000-0000-0000-0000000000d2'$$, 1);
SELECT tt.expect_ok('D14a member removes an edge',
  $$DELETE FROM public.task_dependencies WHERE task_id = '00000000-0000-0000-0000-0000000000d5'$$);
SELECT tt.expect_count('D14b ...it is gone', $$SELECT 1 FROM public.task_dependencies$$, 4);

-- ================================================================= CASCADES
SELECT tt.as_user('00000000-0000-0000-0000-0000000000a1');  -- owner
SELECT tt.expect_ok('C1 owner deletes task B', $$DELETE FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d2'$$);
SELECT tt.expect_count('C2 edges touching B are cascaded away (A→B, D→B, B→C)',
  $$SELECT 1 FROM public.task_dependencies WHERE task_id = '00000000-0000-0000-0000-0000000000d2'
       OR depends_on_id = '00000000-0000-0000-0000-0000000000d2'$$, 0);
SELECT tt.expect_ok('C3 owner deletes parent A', $$DELETE FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d1'$$);
SELECT tt.expect_count('C4 deleting the parent deletes its subtasks',
  $$SELECT 1 FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 0);

SELECT tt.as_admin();
DO $$ BEGIN RAISE NOTICE '--- all subtask/dependency checks passed ---'; END $$;
ROLLBACK;
