-- Behavioural checks for 20261209140000_saved_views.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA sv;
GRANT USAGE ON SCHEMA sv TO authenticated;

CREATE FUNCTION sv.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION sv.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION sv.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION sv.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION sv.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner a1, admin a5, member (editor) a2, viewer a3, second member a6. Workspace X: outsider a4.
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
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', 'P2'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'PX');

-- ================================================================= CREATING
SELECT sv.as_user('00000000-0000-0000-0000-0000000000a2');  -- member (editor)

SELECT sv.expect_ok('V1 a member saves a private view (workspace and author are derived)',
  $$INSERT INTO public.saved_views (id, project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', '  Overdue  ', '{"view":"list","filters":{"due":"overdue"}}')$$);
SELECT sv.as_admin();
SELECT sv.expect_count('V1b workspace_id came from the project, author from the session, name was trimmed',
  $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1' AND workspace_id = '00000000-0000-0000-0000-0000000000b1' AND created_by = '00000000-0000-0000-0000-0000000000a2' AND name = 'Overdue' AND shared = false$$, 1);

SELECT sv.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT sv.expect_ok('V2 a member shares a view with the team',
  $$INSERT INTO public.saved_views (id, project_id, name, shared, config) VALUES ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', 'Team sprint', true, '{}')$$);

SELECT sv.expect_error('V3 a foreign project is invisible to the caller, and a forged workspace_id is overwritten anyway',
  $$INSERT INTO public.saved_views (project_id, workspace_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b1', 'Sneaky', '{}')$$, 'Project not found|row-level security');
SELECT sv.expect_error('V4 cannot author a view as someone else',
  $$INSERT INTO public.saved_views (project_id, name, config, created_by) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Forged', '{}', '00000000-0000-0000-0000-0000000000a1')$$, 'row-level security');
SELECT sv.expect_error('V5 duplicate name for the same person (case/space-insensitive) is refused',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', ' overdue ', '{}')$$, 'duplicate|unique');
SELECT sv.expect_ok('V5b the same name in another project is fine',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c2', 'Overdue', '{}')$$);
SELECT sv.expect_error('V6 blank name',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', '   ', '{}')$$, 'name_length|check');
SELECT sv.expect_error('V7 name over 60 characters',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', repeat('x', 61), '{}')$$, 'name_length|check');
SELECT sv.expect_error('V8 config must be an object',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Arr', '[1,2]')$$, 'config_object|check');
SELECT sv.expect_error('V9 config has a size cap',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Huge', jsonb_build_object('blob', repeat('x', 5000)))$$, 'config_size|check');
SELECT sv.expect_error('V10 unknown project',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-00000000dead', 'Ghost', '{}')$$, 'not found|foreign key');

-- ================================================================= VIEWERS
SELECT sv.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT sv.expect_ok('W1 a viewer may keep a private view',
  $$INSERT INTO public.saved_views (id, project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c1', 'My lens', '{}')$$);
SELECT sv.expect_error('W2 ...but may not share one with the team',
  $$INSERT INTO public.saved_views (project_id, name, shared, config) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Broadcast', true, '{}')$$, 'row-level security');
SELECT sv.expect_error('W2b ...nor flip a private view to shared',
  $$UPDATE public.saved_views SET shared = true WHERE id = '00000000-0000-0000-0000-0000000000e3'$$, 'row-level security');
SELECT sv.expect_count('W3 a viewer sees the team''s shared view and their own, not the member''s private one',
  $$SELECT 1 FROM public.saved_views$$, 2);

-- ================================================================= VISIBILITY
SELECT sv.as_user('00000000-0000-0000-0000-0000000000a6');  -- second member
SELECT sv.expect_count('S1 another member sees only the shared view', $$SELECT 1 FROM public.saved_views$$, 1);
SELECT sv.expect_count('S1b ...and it is the shared one',
  $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e2'$$, 1);

SELECT sv.as_user('00000000-0000-0000-0000-0000000000a4');  -- outsider (other workspace)
SELECT sv.expect_count('S2 an outsider sees nothing, shared or not', $$SELECT 1 FROM public.saved_views$$, 0);
SELECT sv.expect_error('S3 an outsider cannot create a view in W',
  $$INSERT INTO public.saved_views (project_id, name, config) VALUES ('00000000-0000-0000-0000-0000000000c1', 'Intruder', '{}')$$, 'Project not found|row-level security');

-- ================================================================= CHANGING / DELETING
SELECT sv.as_user('00000000-0000-0000-0000-0000000000a6');
SELECT sv.expect_ok('C1 a teammate''s edit of the shared view runs...',
  $$UPDATE public.saved_views SET name = 'Hijacked' WHERE id = '00000000-0000-0000-0000-0000000000e2'$$);
SELECT sv.expect_count('C1b ...but changed nothing', $$SELECT 1 FROM public.saved_views WHERE name = 'Hijacked'$$, 0);
SELECT sv.expect_ok('C2 a teammate''s delete runs...',
  $$DELETE FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e2'$$);
SELECT sv.expect_count('C2b ...but deleted nothing', $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e2'$$, 1);

SELECT sv.as_user('00000000-0000-0000-0000-0000000000a2');  -- creator
SELECT sv.expect_ok('C3 the creator updates the config',
  $$UPDATE public.saved_views SET config = '{"view":"table"}' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT sv.expect_count('C3b ...and it stuck',
  $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1' AND config->>'view' = 'table'$$, 1);
SELECT sv.expect_error('C4 a view cannot be moved to another project',
  $$UPDATE public.saved_views SET project_id = '00000000-0000-0000-0000-0000000000c2' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved');
SELECT sv.expect_error('C5 a view cannot be re-authored',
  $$UPDATE public.saved_views SET created_by = '00000000-0000-0000-0000-0000000000a1' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved|row-level security');
SELECT sv.expect_error('C5b a view cannot be moved into a foreign workspace project',
  $$UPDATE public.saved_views SET project_id = '00000000-0000-0000-0000-0000000000c3' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 'cannot be moved');
SELECT sv.expect_ok('C6 a client-supplied updated_at is ignored (the trigger owns it)',
  $$UPDATE public.saved_views SET name = 'Overdue!', updated_at = '2000-01-01' WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT sv.expect_count('C6b ...so it did not go back to 2000',
  $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1' AND name = 'Overdue!' AND updated_at > '2020-01-01'$$, 1);

SELECT sv.as_user('00000000-0000-0000-0000-0000000000a5');  -- admin
SELECT sv.expect_ok('A1 an admin can retire a teammate''s shared view',
  $$DELETE FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e2'$$);
SELECT sv.expect_count('A1b ...and it is gone', $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e2'$$, 0);
SELECT sv.expect_count('A2 an admin still cannot read a teammate''s PRIVATE view',
  $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 0);
SELECT sv.expect_ok('A2b ...and so cannot delete it either (invisible rows match nothing)',
  $$DELETE FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);

SELECT sv.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT sv.expect_count('A2c the private view is still there', $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 1);
SELECT sv.expect_ok('C7 the creator deletes their own view',
  $$DELETE FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1'$$);
SELECT sv.expect_count('C7b ...gone', $$SELECT 1 FROM public.saved_views WHERE id = '00000000-0000-0000-0000-0000000000e1'$$, 0);

-- ================================================================= CASCADES
SELECT sv.as_admin();
SELECT sv.expect_ok('D1 deleting a project removes its views',
  $$DELETE FROM public.projects WHERE id = '00000000-0000-0000-0000-0000000000c2'$$);
SELECT sv.expect_count('D1b ...no orphans', $$SELECT 1 FROM public.saved_views WHERE project_id = '00000000-0000-0000-0000-0000000000c2'$$, 0);

DO $$ BEGIN RAISE NOTICE '--- all saved-view checks passed ---'; END $$;
ROLLBACK;
