-- Behavioural checks for 20261224090000_account_deletion.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA ad;
GRANT USAGE ON SCHEMA ad TO authenticated;

CREATE FUNCTION ad.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION ad.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION ad.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION ad.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION ad.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Team W: owner a1, member a2. Solo S: only a2. Team X: owner a4, nobody else.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@t.test');

INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'Team W', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2', 'Solo S', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000b3', 'Team X', '00000000-0000-0000-0000-0000000000a4');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member');

INSERT INTO public.projects (id, workspace_id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'PW', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b2', 'PS', '00000000-0000-0000-0000-0000000000a2');

INSERT INTO public.tasks (id, project_id, title, created_by, owner_id) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Shared task', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', 'Solo task', '00000000-0000-0000-0000-0000000000a2', NULL);

INSERT INTO public.cycles (workspace_id, name, starts_on, ends_on, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'C', '2026-01-01', '2026-01-07', '00000000-0000-0000-0000-0000000000a2');

INSERT INTO public.financial_entries (workspace_id, type, amount, description, visibility, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'income', 100, 'Team invoice', 'workspace', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000b1', 'expense', 5, 'My lunch', 'personal', '00000000-0000-0000-0000-0000000000a2');

INSERT INTO public.workspace_invites (workspace_id, email, inviter_id) VALUES
  ('00000000-0000-0000-0000-0000000000b3', 'Member@t.test', '00000000-0000-0000-0000-0000000000a4');

INSERT INTO public.task_comments (task_id, workspace_id, project_id, user_id, content) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'on it'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'solo note');
INSERT INTO public.focus_sessions (task_id, workspace_id, project_id, user_id, status) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'completed'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'completed');

-- ---------------------------------------------------------------- deleting a project
INSERT INTO public.projects (id, workspace_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000b1', 'Old project');
INSERT INTO public.tasks (id, project_id, title) VALUES
  ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000c9', 'Old task');
INSERT INTO public.task_comments (task_id, workspace_id, project_id, user_id, content) VALUES
  ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c9', '00000000-0000-0000-0000-0000000000a1', 'old comment');
SELECT ad.as_user('00000000-0000-0000-0000-0000000000a1');
SELECT ad.expect_ok('a project with comments can be deleted',
  $$DELETE FROM public.projects WHERE id = '00000000-0000-0000-0000-0000000000c9'$$);
SELECT ad.expect_count('...and its comments went with it',
  $$SELECT 1 FROM public.task_comments WHERE content = 'old comment'$$, 0);
SELECT ad.as_admin();

-- ---------------------------------------------------------------- deleting a workspace
SELECT ad.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ad.expect_error('the last owner still cannot leave their workspace',
  $$DELETE FROM public.workspace_members WHERE workspace_id = '00000000-0000-0000-0000-0000000000b2'$$, 'at least one owner');
SELECT ad.expect_count('a member cannot delete a team workspace',
  $$SELECT 1 FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, 1);
DELETE FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b1';
SELECT ad.expect_count('...and the attempt removed nothing',
  $$SELECT 1 FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, 1);
SELECT ad.as_admin();

SELECT ad.as_user('00000000-0000-0000-0000-0000000000a4');
SELECT ad.expect_ok('an owner can delete their workspace',
  $$DELETE FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b3'$$);
SELECT ad.expect_count('...and it is gone',
  $$SELECT 1 FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b3'$$, 0);
SELECT ad.as_admin();
INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b4', 'Team Y', '00000000-0000-0000-0000-0000000000a4');
INSERT INTO public.workspace_invites (workspace_id, email, inviter_id) VALUES
  ('00000000-0000-0000-0000-0000000000b4', 'Member@t.test', '00000000-0000-0000-0000-0000000000a4');

-- ---------------------------------------------------------------- deleting an account
SELECT set_config('request.jwt.claim.sub', '', true);
SET LOCAL ROLE anon;
RESET ROLE;
SELECT ad.expect_count('anonymous callers have no access to delete_my_account',
  $$SELECT 1 WHERE has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE')$$, 0);

SELECT ad.as_user('00000000-0000-0000-0000-0000000000a1');
SELECT ad.expect_error('the only owner of a shared workspace is told to hand it over first',
  $$SELECT public.delete_my_account()$$, 'Team W');
SELECT ad.as_admin();
SELECT ad.expect_count('...and keeps their account', $$SELECT 1 FROM auth.users WHERE email = 'owner@t.test'$$, 1);

SELECT ad.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ad.expect_ok('a member can delete their account', $$SELECT public.delete_my_account()$$);
SELECT ad.as_admin();

SELECT ad.expect_count('the login is gone', $$SELECT 1 FROM auth.users WHERE id = '00000000-0000-0000-0000-0000000000a2'$$, 0);
SELECT ad.expect_count('the profile is gone', $$SELECT 1 FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a2'$$, 0);
SELECT ad.expect_count('memberships are gone', $$SELECT 1 FROM public.workspace_members WHERE user_id = '00000000-0000-0000-0000-0000000000a2'$$, 0);
SELECT ad.expect_count('workspaces only they used are gone', $$SELECT 1 FROM public.workspaces WHERE id = '00000000-0000-0000-0000-0000000000b2'$$, 0);
SELECT ad.expect_count('invites to their email are gone', $$SELECT 1 FROM public.workspace_invites WHERE lower(email) = 'member@t.test'$$, 0);
SELECT ad.expect_count('the team keeps the shared task, unassigned and without an author',
  $$SELECT 1 FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d1' AND owner_id IS NULL AND created_by IS NULL$$, 1);
SELECT ad.expect_count('the team keeps its project', $$SELECT 1 FROM public.projects WHERE id = '00000000-0000-0000-0000-0000000000c1'$$, 1);
SELECT ad.expect_count('the team keeps the comment, without an author',
  $$SELECT 1 FROM public.task_comments WHERE content = 'on it' AND user_id IS NULL$$, 1);
SELECT ad.expect_count('the team keeps its books', $$SELECT 1 FROM public.financial_entries WHERE description = 'Team invoice'$$, 1);
SELECT ad.expect_count('personal finance entries are gone', $$SELECT 1 FROM public.financial_entries WHERE description = 'My lunch'$$, 0);
SELECT ad.expect_count('other accounts are untouched', $$SELECT 1 FROM auth.users WHERE email IN ('owner@t.test', 'outsider@t.test')$$, 2);

ROLLBACK;
