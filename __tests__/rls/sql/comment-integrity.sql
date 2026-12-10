-- Behavioural checks for 20261209160000_comment_integrity.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA ci;
GRANT USAGE ON SCHEMA ci TO authenticated;

CREATE FUNCTION ci.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

-- Back to the superuser AND forget the previous caller, like a service-role/maintenance connection (otherwise
-- guard triggers that read auth.uid() would still see the last test user).
CREATE FUNCTION ci.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;

CREATE FUNCTION ci.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION ci.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION ci.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner a1, editor a2 (author), editor a6 (other), admin a5, viewer a3. Workspace X: a4 (owns task dX).
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'author@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'xowner@t.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'admin@t.test'),
  ('00000000-0000-0000-0000-0000000000a6', 'other@t.test');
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
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', 'P2'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'PX');
INSERT INTO public.tasks (id, project_id, title, created_by, owner_id) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'In W', '00000000-0000-0000-0000-0000000000a1', NULL),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', 'Also in W', '00000000-0000-0000-0000-0000000000a1', NULL),
  ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000c3', 'In X', '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a4');
DELETE FROM public.notifications;

-- ================================================================= posting
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');  -- editor

SELECT ci.expect_ok('P1 an editor comments on a task in their workspace',
  $$INSERT INTO public.task_comments (id, task_id, workspace_id, project_id, user_id, content) VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'first')$$);

SELECT ci.expect_error('P2 REGRESSION: your own workspace_id + a FOREIGN task_id is refused (it used to pass RLS and notify the foreign task owner)',
  $$INSERT INTO public.task_comments (task_id, workspace_id, project_id, user_id, content) VALUES ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'spam')$$, 'Task not found|row-level security');
SELECT ci.as_admin();
SELECT ci.expect_count('P3 ...and the foreign task owner received nothing',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a4'$$, 0);
SELECT ci.expect_count('P3b ...and no stray comment exists on the foreign task',
  $$SELECT 1 FROM public.task_comments WHERE task_id = '00000000-0000-0000-0000-0000000000d9'$$, 0);

SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_ok('P4 a client-supplied workspace/project is overwritten from the task (wrong project is corrected, not trusted)',
  $$INSERT INTO public.task_comments (id, task_id, workspace_id, project_id, user_id, content) VALUES ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', 'on d2 but claims P1')$$);
SELECT ci.as_admin();
SELECT ci.expect_count('P4b ...stored with the task''s real project',
  $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e2' AND project_id = '00000000-0000-0000-0000-0000000000c2' AND workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 1);

SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_error('P5 a task that does not exist',
  $$INSERT INTO public.task_comments (task_id, workspace_id, user_id, content) VALUES ('00000000-0000-0000-0000-00000000dead', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'x')$$, 'Task not found|foreign key|row-level security');
SELECT ci.expect_error('P6 cannot post as someone else',
  $$INSERT INTO public.task_comments (task_id, workspace_id, user_id, content) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a6', 'forged')$$, 'row-level security');

SELECT ci.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT ci.expect_error('P7 a viewer cannot comment',
  $$INSERT INTO public.task_comments (task_id, workspace_id, user_id, content) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'hi')$$, 'row-level security');

-- ================================================================= editing
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');  -- author
SELECT ci.expect_ok('E1 the author edits the text',
  $$UPDATE public.task_comments SET content = 'first (edited)' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('E1b ...and it is marked as edited',
  $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1' AND content = 'first (edited)' AND edited_at IS NOT NULL$$, 1);
SELECT ci.expect_count('E1c a comment never edited has no edited_at',
  $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e2' AND edited_at IS NULL$$, 1);

SELECT ci.expect_error('E2 REGRESSION: a comment cannot be moved to a foreign task (it used to be possible)',
  $$UPDATE public.task_comments SET task_id = '00000000-0000-0000-0000-0000000000d9' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved|row-level security');
SELECT ci.expect_error('E3 REGRESSION: nor re-homed into another workspace (cross-tenant content injection)',
  $$UPDATE public.task_comments SET workspace_id = '00000000-0000-0000-0000-0000000000b2' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved|row-level security');
SELECT ci.expect_error('E4 nor to another task in the same workspace',
  $$UPDATE public.task_comments SET task_id = '00000000-0000-0000-0000-0000000000d2' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved');
SELECT ci.expect_error('E5 nor re-attributed to another user',
  $$UPDATE public.task_comments SET user_id = '00000000-0000-0000-0000-0000000000a6' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved|row-level security');
SELECT ci.expect_error('E6 an edit that empties the comment is refused',
  $$UPDATE public.task_comments SET content = '' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'content_length|check');

SELECT ci.as_user('00000000-0000-0000-0000-0000000000a6');  -- another editor
SELECT ci.expect_ok('E7 another editor''s edit runs...',
  $$UPDATE public.task_comments SET content = 'hijack' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('E7b ...but changed nothing', $$SELECT 1 FROM public.task_comments WHERE content = 'hijack'$$, 0);

SELECT ci.as_user('00000000-0000-0000-0000-0000000000a5');  -- admin
SELECT ci.expect_ok('E8 an admin''s edit of someone else''s words runs...',
  $$UPDATE public.task_comments SET content = 'censored' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('E8b ...but admins may delete, not rewrite, other people''s comments', $$SELECT 1 FROM public.task_comments WHERE content = 'censored'$$, 0);

-- ================================================================= demotion / removal
SELECT ci.as_admin();
-- (scoped to W: the signup trigger also made each user the owner of a personal workspace)
UPDATE public.workspace_members SET role = 'viewer' WHERE user_id = '00000000-0000-0000-0000-0000000000a2' AND workspace_id = '00000000-0000-0000-0000-0000000000b1';
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_ok('D1 a demoted (now read-only) author''s edit runs...',
  $$UPDATE public.task_comments SET content = 'sneaky after demotion' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('D1b REGRESSION: ...but changed nothing (it used to succeed)',
  $$SELECT 1 FROM public.task_comments WHERE content = 'sneaky after demotion'$$, 0);
SELECT ci.as_admin();
DELETE FROM public.workspace_members WHERE user_id = '00000000-0000-0000-0000-0000000000a2' AND workspace_id = '00000000-0000-0000-0000-0000000000b1';
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_ok('D2 a REMOVED member''s edit runs...',
  $$UPDATE public.task_comments SET content = 'ghost edit' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.as_admin();
SELECT ci.expect_count('D2b ...but changed nothing', $$SELECT 1 FROM public.task_comments WHERE content = 'ghost edit'$$, 0);
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_ok('D3 a removed member''s delete runs...', $$DELETE FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.as_admin();
SELECT ci.expect_count('D3b ...but deleted nothing (they can no longer even see the workspace)',
  $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 1);
INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member');

-- ================================================================= deleting
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a6');
SELECT ci.expect_ok('X1 another editor''s delete runs...', $$DELETE FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('X1b ...but deleted nothing', $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 1);
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a5');
SELECT ci.expect_ok('X2 an admin removes someone else''s comment', $$DELETE FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT ci.expect_count('X2b ...gone', $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 0);
SELECT ci.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT ci.expect_ok('X3 the author deletes their own comment', $$DELETE FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e2'$$);
SELECT ci.expect_count('X3b ...gone', $$SELECT 1 FROM public.task_comments WHERE id = '00000000-0000-0000-0000-0000000000e2'$$, 0);

DO $$ BEGIN RAISE NOTICE '--- all comment-integrity checks passed ---'; END $$;
ROLLBACK;
