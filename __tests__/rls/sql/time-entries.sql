-- Behavioural checks for 20261209110000_time_entries.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA tm;
GRANT USAGE ON SCHEMA tm TO authenticated;

CREATE FUNCTION tm.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION tm.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION tm.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION tm.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION tm.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner a1, admin a5, members a2 + a6, viewer a3. Workspace X: outsider a4.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@t.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'admin@t.test'),
  ('00000000-0000-0000-0000-0000000000a6', 'member2@t.test');

INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2', 'X', '00000000-0000-0000-0000-0000000000a4');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'viewer'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a5', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a6', 'member');

INSERT INTO public.projects (id, workspace_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P1'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'PX');

INSERT INTO public.tasks (id, project_id, title, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'A', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000c3', 'Z', '00000000-0000-0000-0000-0000000000a4');

-- ================================================================= LOGGING
SELECT tm.as_user('00000000-0000-0000-0000-0000000000a2');  -- member

SELECT tm.expect_ok('T1 member logs 90 minutes on a task',
  $$INSERT INTO public.time_entries (id, task_id, minutes, note)
    VALUES ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000d1', 90, 'spec review')$$);

SELECT tm.expect_count('T1b workspace_id was derived from the task and user_id defaulted to the caller',
  $$SELECT 1 FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1'
      AND workspace_id = '00000000-0000-0000-0000-0000000000b1'
      AND user_id = '00000000-0000-0000-0000-0000000000a2'$$, 1);

SELECT tm.expect_ok('T1c a client-supplied workspace_id is ignored (overwritten by the trigger)',
  $$INSERT INTO public.time_entries (workspace_id, task_id, minutes)
    VALUES ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000d1', 5)$$);
SELECT tm.expect_count('T1d ...and it landed in the task''s real workspace',
  $$SELECT 1 FROM public.time_entries WHERE minutes = 5 AND workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 1);

SELECT tm.expect_error('T2 zero minutes is rejected',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', 0)$$, 'minutes_range|check');
SELECT tm.expect_error('T3 negative minutes is rejected',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', -10)$$, 'minutes_range|check');
SELECT tm.expect_error('T4 more than a day is rejected',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', 1441)$$, 'minutes_range|check');
SELECT tm.expect_ok('T4b exactly a day is allowed',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', 1440)$$);
SELECT tm.expect_error('T5 an over-long note is rejected',
  $$INSERT INTO public.time_entries (task_id, minutes, note) VALUES ('00000000-0000-0000-0000-0000000000d1', 5, repeat('x', 501))$$, 'note_length|check');
SELECT tm.expect_error('T6 logging time as someone else is rejected',
  $$INSERT INTO public.time_entries (task_id, user_id, minutes)
    VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a6', 30)$$, 'row-level security');
SELECT tm.expect_error('T7 a non-existent task is rejected',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-00000000ffff', 30)$$, 'Task not found');

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT tm.expect_error('T8 a viewer cannot log time',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', 30)$$, 'row-level security');
SELECT tm.expect_count('T8b ...but can read the entries', $$SELECT 1 FROM public.time_entries$$, 3);

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a4');  -- outsider
SELECT tm.expect_count('T9 an outsider sees no entries from another workspace', $$SELECT 1 FROM public.time_entries$$, 0);
-- The task is invisible to them under RLS, so the trigger reports "not found" (it must not confirm the task exists).
SELECT tm.expect_error('T10 an outsider cannot log time on another workspace''s task',
  $$INSERT INTO public.time_entries (task_id, minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', 30)$$, 'Task not found|row-level security');

-- ================================================================= EDIT / DELETE
SELECT tm.as_user('00000000-0000-0000-0000-0000000000a2');  -- member (author)
SELECT tm.expect_ok('E1 an UPDATE is a no-op, not an error (no UPDATE policy)',
  $$UPDATE public.time_entries SET minutes = 999 WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT tm.expect_count('E1b ...and the entry is unchanged (entries are immutable)',
  $$SELECT 1 FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1' AND minutes = 90$$, 1);

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a6');  -- a different member
SELECT tm.expect_ok('E2 another member''s delete runs...', $$DELETE FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT tm.expect_count('E2b ...but deleted nothing',
  $$SELECT 1 FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1'$$, 1);

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT tm.expect_ok('E3 a viewer''s delete runs...', $$DELETE FROM public.time_entries$$);
SELECT tm.expect_count('E3b ...but deleted nothing', $$SELECT 1 FROM public.time_entries$$, 3);

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a5');  -- admin
SELECT tm.expect_ok('E4 an admin removes someone else''s entry',
  $$DELETE FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT tm.expect_count('E4b ...it is gone', $$SELECT 1 FROM public.time_entries WHERE id = '00000000-0000-0000-0000-0000000000f1'$$, 0);

SELECT tm.as_user('00000000-0000-0000-0000-0000000000a2');  -- member (author of the rest)
SELECT tm.expect_ok('E5 an author removes their own entries', $$DELETE FROM public.time_entries WHERE minutes = 5$$);
SELECT tm.expect_count('E5b ...it is gone', $$SELECT 1 FROM public.time_entries WHERE minutes = 5$$, 0);

-- ================================================================= CASCADE
SELECT tm.as_user('00000000-0000-0000-0000-0000000000a1');  -- owner
SELECT tm.expect_ok('C1 owner deletes the task', $$DELETE FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d1'$$);
SELECT tm.expect_count('C2 its time entries went with it', $$SELECT 1 FROM public.time_entries$$, 0);

SELECT tm.as_admin();
DO $$ BEGIN RAISE NOTICE '--- all time-entry checks passed ---'; END $$;
ROLLBACK;
