-- Behavioural checks for 20261209130000_focus_actual_seconds.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA fa;
GRANT USAGE ON SCHEMA fa TO authenticated;

CREATE FUNCTION fa.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION fa.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION fa.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION fa.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION fa.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test');
INSERT INTO public.workspaces (id, name, created_by) VALUES ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.projects (id, workspace_id, name) VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P1');
INSERT INTO public.tasks (id, project_id, title, created_by) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'A', '00000000-0000-0000-0000-0000000000a1');

CREATE FUNCTION fa.pomodoros() RETURNS int LANGUAGE sql AS $$ SELECT completed_pomodoros FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d1' $$;

SELECT fa.expect_count('P0 the task starts with no pomodoros', $$SELECT 1 WHERE fa.pomodoros() = 0$$, 1);

SELECT fa.expect_ok('P1 a full 25-minute session completes',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes, actual_seconds) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25, 1500)$$);
SELECT fa.expect_count('P1b ...and counts as a pomodoro', $$SELECT 1 WHERE fa.pomodoros() = 1$$, 1);

SELECT fa.expect_ok('P2 a session ended after 2 minutes completes',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes, actual_seconds) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25, 120)$$);
SELECT fa.expect_count('P2b ...but is NOT counted as a pomodoro', $$SELECT 1 WHERE fa.pomodoros() = 1$$, 1);

SELECT fa.expect_ok('P3 exactly half the planned time (750s of 1500s)',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes, actual_seconds) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25, 750)$$);
SELECT fa.expect_count('P3b ...counts', $$SELECT 1 WHERE fa.pomodoros() = 2$$, 1);

SELECT fa.expect_ok('P4 a session one second short of half (749s)',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes, actual_seconds) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25, 749)$$);
SELECT fa.expect_count('P4b ...does not', $$SELECT 1 WHERE fa.pomodoros() = 2$$, 1);

SELECT fa.expect_ok('P5 a legacy row with no measurement (NULL) completes',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25)$$);
SELECT fa.expect_count('P5b ...keeps the old behaviour and counts', $$SELECT 1 WHERE fa.pomodoros() = 3$$, 1);

-- The real flow: active -> completed in one UPDATE that also sets actual_seconds.
INSERT INTO public.focus_sessions (id, task_id, user_id, status, duration_minutes) VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'active', 25);
SELECT fa.expect_count('P6 starting a session counts nothing yet', $$SELECT 1 WHERE fa.pomodoros() = 3$$, 1);
SELECT fa.expect_ok('P6b completing it early (60s) in one UPDATE',
  $$UPDATE public.focus_sessions SET status = 'completed', actual_seconds = 60 WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT fa.expect_count('P6c ...is not counted', $$SELECT 1 WHERE fa.pomodoros() = 3$$, 1);
SELECT fa.expect_ok('P6d a repeated completion UPDATE is harmless',
  $$UPDATE public.focus_sessions SET status = 'completed', actual_seconds = 1500 WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT fa.expect_count('P6e ...and cannot retroactively add a pomodoro (the status did not change)', $$SELECT 1 WHERE fa.pomodoros() = 3$$, 1);

INSERT INTO public.focus_sessions (id, task_id, user_id, status, duration_minutes) VALUES ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'active', 25);
SELECT fa.expect_ok('P7 a full session completing from active', $$UPDATE public.focus_sessions SET status = 'completed', actual_seconds = 1500 WHERE id = '00000000-0000-0000-0000-0000000000e2'$$);
SELECT fa.expect_count('P7b ...counts exactly once', $$SELECT 1 WHERE fa.pomodoros() = 4$$, 1);

SELECT fa.expect_error('C1 negative actual_seconds is rejected',
  $$INSERT INTO public.focus_sessions (task_id, user_id, status, duration_minutes, actual_seconds) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000a1', 'completed', 25, -1)$$, 'actual_seconds_nonneg|check');

DO $$ BEGIN RAISE NOTICE '--- all focus actual-seconds checks passed ---'; END $$;
ROLLBACK;
