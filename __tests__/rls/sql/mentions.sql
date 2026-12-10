-- Behavioural checks for 20261209150000_mentions.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA mn;
GRANT USAGE ON SCHEMA mn TO authenticated;

CREATE FUNCTION mn.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION mn.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION mn.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION mn.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

-- Counts rows of a query run as the SUPERUSER (notifications are read-restricted per recipient, so we check the
-- table directly and test recipient visibility separately).
CREATE FUNCTION mn.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- Post a comment as the CURRENT role (the author), the way the app does: client supplies workspace/project/user.
CREATE FUNCTION mn.post(body text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.task_comments (task_id, workspace_id, project_id, user_id, content)
  VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1',
          '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2', body);
END $$;

CREATE FUNCTION mn.tok(name text, id uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT '@[' || name || '](user:' || id::text || ')'
$$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner a1 (created the task), author a2, mentioned a3, bystander a5 (task owner/assignee).
-- Workspace X: outsider a4. Plus 22 extra members for the per-comment cap.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'author@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'mentioned@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@t.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'bystander@t.test');
INSERT INTO auth.users (id, email)
  SELECT ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, 'bulk' || g || '@t.test' FROM generate_series(1, 22) g;

INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2', 'X', '00000000-0000-0000-0000-0000000000a4');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a5', 'member');
INSERT INTO public.workspace_members (workspace_id, user_id, role)
  SELECT '00000000-0000-0000-0000-0000000000b1', ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, 'member' FROM generate_series(1, 22) g;

INSERT INTO public.projects (id, workspace_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P1');
-- owner a5, creator a1: with no mentions, both receive a plain 'comment' notification.
INSERT INTO public.tasks (id, project_id, title, created_by, owner_id) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Ship it', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a5');
DELETE FROM public.notifications;  -- drop the 'assigned' notification the fixture itself caused

-- ================================================================= a plain comment (baseline: behaviour unchanged)
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');  -- author
SELECT mn.expect_ok('B1 a plain comment is accepted', $$SELECT mn.post('looks good to me')$$);
SELECT mn.as_admin();
SELECT mn.expect_count('B2 owner and creator each get one plain comment notification',
  $$SELECT 1 FROM public.notifications WHERE type = 'comment' AND user_id IN ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a5')$$, 2);
SELECT mn.expect_count('B3 ...and nobody got a mention', $$SELECT 1 FROM public.notifications WHERE type = 'mention'$$, 0);
SELECT mn.expect_count('B4 the author is never notified of their own comment',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a2'$$, 0);
DELETE FROM public.notifications;

-- ================================================================= mentions
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('M1 a comment that mentions a teammate',
  $$SELECT mn.post('hey ' || mn.tok('Mia', '00000000-0000-0000-0000-0000000000a3') || ', can you review?')$$);
SELECT mn.as_admin();
SELECT mn.expect_count('M1b the mentioned member gets exactly one mention notification',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention' AND user_id = '00000000-0000-0000-0000-0000000000a3'$$, 1);
SELECT mn.expect_count('M1c ...whose body shows "@Mia", not raw markup',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention' AND body = 'hey @Mia, can you review?'$$, 1);
SELECT mn.expect_count('M1d ...and it carries the author as actor and the task',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention' AND actor_id = '00000000-0000-0000-0000-0000000000a2' AND task_id = '00000000-0000-0000-0000-0000000000d1'$$, 1);
SELECT mn.expect_count('M2 owner/creator who were NOT mentioned still get the plain comment notification',
  $$SELECT 1 FROM public.notifications WHERE type = 'comment' AND user_id IN ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a5')$$, 2);
SELECT mn.expect_count('M2b ...and the comment notification body is also de-tokenised',
  $$SELECT 1 FROM public.notifications WHERE type = 'comment' AND body NOT LIKE '%user:%'$$, 2);
DELETE FROM public.notifications;

SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('M3 mentioning the task owner',
  $$SELECT mn.post(mn.tok('Bo', '00000000-0000-0000-0000-0000000000a5') || ' please look')$$);
SELECT mn.as_admin();
SELECT mn.expect_count('M3b the mentioned owner gets ONE notification, of type mention (not also a comment)',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a5'$$, 1);
SELECT mn.expect_count('M3c ...it is the mention',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a5' AND type = 'mention'$$, 1);
SELECT mn.expect_count('M3d the creator (not mentioned) still gets the comment notification',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a1' AND type = 'comment'$$, 1);
DELETE FROM public.notifications;

SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('M4 mentioning yourself, and the same person twice',
  $$SELECT mn.post(mn.tok('Me', '00000000-0000-0000-0000-0000000000a2') || ' ' || mn.tok('Mia', '00000000-0000-0000-0000-0000000000a3') || ' ' || '@[MIA again](user:00000000-0000-0000-0000-0000000000A3)')$$);
SELECT mn.as_admin();
SELECT mn.expect_count('M4b no self-notification',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a2'$$, 0);
SELECT mn.expect_count('M4c a person mentioned twice (even in different letter case) is notified once',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention' AND user_id = '00000000-0000-0000-0000-0000000000a3'$$, 1);
DELETE FROM public.notifications;

-- ================================================================= forged / hostile tokens
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('F1 a token naming someone in ANOTHER workspace is accepted as text but pings nobody',
  $$SELECT mn.post('psst ' || mn.tok('Outsider', '00000000-0000-0000-0000-0000000000a4'))$$);
SELECT mn.expect_ok('F2 a token with a uuid that does not exist is harmless',
  $$SELECT mn.post('ghost ' || mn.tok('Nobody', '00000000-0000-0000-0000-00000000dead'))$$);
SELECT mn.expect_ok('F3 malformed tokens (bad uuid, no brackets, empty name, newline in name) are just text',
  $$SELECT mn.post(E'@[X](user:not-a-uuid) @Mia(user:00000000-0000-0000-0000-0000000000a3) @[](user:00000000-0000-0000-0000-0000000000a3) @[a\nb](user:00000000-0000-0000-0000-0000000000a3)')$$);
SELECT mn.as_admin();
SELECT mn.expect_count('F4 none of those produced a mention',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention'$$, 0);
SELECT mn.expect_count('F5 outsider received nothing at all',
  $$SELECT 1 FROM public.notifications WHERE user_id = '00000000-0000-0000-0000-0000000000a4'$$, 0);
DELETE FROM public.notifications;

-- ================================================================= spam cap
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('S1 a comment that mentions 22 people',
  $$SELECT mn.post((SELECT string_agg(mn.tok('B' || g, ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid), ' ') FROM generate_series(1, 22) g))$$);
SELECT mn.as_admin();
SELECT mn.expect_count('S2 at most 20 people are notified per comment',
  $$SELECT 1 FROM public.notifications WHERE type = 'mention'$$, 20);
DELETE FROM public.notifications;

-- ================================================================= recipient visibility (RLS on notifications)
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('R0 setup: mention Mia', $$SELECT mn.post('fyi ' || mn.tok('Mia', '00000000-0000-0000-0000-0000000000a3'))$$);
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a3');
SELECT mn.expect_count('R1 the mentioned person can read their notification', $$SELECT 1 FROM public.notifications WHERE type = 'mention'$$, 1);
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a5');
SELECT mn.expect_count('R2 a different member cannot see it', $$SELECT 1 FROM public.notifications WHERE type = 'mention'$$, 0);

-- ================================================================= constraints
SELECT mn.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT mn.expect_ok('L1 a 4000-character comment is accepted', $$SELECT mn.post(repeat('x', 4000))$$);
SELECT mn.expect_error('L2 a 4001-character comment is refused', $$SELECT mn.post(repeat('x', 4001))$$, 'content_length|check');
SELECT mn.expect_error('L3 an empty comment is refused', $$SELECT mn.post('')$$, 'content_length|check');
SELECT mn.as_admin();
SELECT mn.expect_error('L4 the notification type list is still closed (unknown types refused)',
  $$INSERT INTO public.notifications (user_id, workspace_id, type) VALUES ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'nope')$$, 'type_check|check');
SELECT mn.expect_ok('L5 ...and mention is an allowed type',
  $$INSERT INTO public.notifications (user_id, workspace_id, type) VALUES ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000b1', 'mention')$$);

DO $$ BEGIN RAISE NOTICE '--- all mention checks passed ---'; END $$;
ROLLBACK;
