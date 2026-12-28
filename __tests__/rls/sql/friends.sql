-- Friends (20261228090000_friends.sql), run as real roles under RLS. Fails loudly; rolls back.

BEGIN;

CREATE SCHEMA fr;
GRANT USAGE ON SCHEMA fr TO authenticated, anon;

CREATE FUNCTION fr.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION fr.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION fr.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION fr.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION fr.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- Ada and Ben become friends. Eve is a stranger to both, though she shares Ada's workspace.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ada@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'ben@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'eve@t.test');
INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'member');
INSERT INTO public.weekly_rhythm_templates (id, user_id, name, description) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'Mornings', 'private words');
INSERT INTO public.weekly_rhythm_tasks (id, template_id, title, day_of_week) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Read', 1),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'Secret', 1);
INSERT INTO public.weekly_rhythm_logs (user_id, rhythm_task_id, completed_at, proof_note) VALUES
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1', '2026-12-21', 'private proof'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d2', '2026-12-21', 'private proof');
CREATE TABLE fr.code (code text);
GRANT ALL ON fr.code TO authenticated;

-- ---------------------------------------------------------------- pairing
SELECT fr.as_user('00000000-0000-0000-0000-0000000000a1');
INSERT INTO fr.code SELECT public.create_friend_code();
SELECT fr.expect_count('a code reads like ABCD-EFGH', $$SELECT 1 FROM fr.code WHERE code ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'$$, 1);
SELECT fr.expect_error('own code', 'SELECT public.join_friend(code) FROM fr.code', 'your own code');
SELECT fr.expect_count('codes cannot be listed', 'SELECT 1 FROM public.friend_codes', 0);
SELECT fr.expect_error('no friendship without a code',
  $$INSERT INTO public.friendships (user_id, friend_id) VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2')$$, 'row-level security');
SELECT fr.expect_error('no note to a stranger',
  $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'nudge', 'hi', current_date)$$, 'row-level security');

SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT fr.expect_error('wrong code', $$SELECT public.join_friend('AAAA-AAAA')$$, 'wrong, already used');
SELECT fr.expect_ok('typed in small letters with spaces', $$SELECT public.join_friend(' ' || lower(replace(code, '-', ' '))) FROM fr.code$$);
SELECT fr.expect_count('Ben sees the friendship', 'SELECT 1 FROM public.friendships', 1);
SELECT fr.expect_count('nothing shared until Ada says so', 'SELECT 1 FROM public.friend_habits', 0);
SELECT fr.expect_count('no ticks either', 'SELECT 1 FROM public.friend_habit_logs', 0);

SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a3');
SELECT fr.expect_error('a code works once', 'SELECT public.join_friend(code) FROM fr.code', 'already used');
SELECT fr.expect_count('a stranger sees no friendship', 'SELECT 1 FROM public.friendships', 0);

-- ---------------------------------------------------------------- sharing
SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a1');
SELECT fr.expect_count('Ada heard that Ben joined', $$SELECT 1 FROM public.notifications WHERE type = 'friend_joined' AND actor_id = '00000000-0000-0000-0000-0000000000a2'$$, 1);
UPDATE public.weekly_rhythm_tasks SET shared = true WHERE title = 'Read';
INSERT INTO public.weekly_rhythm_tasks (template_id, title, day_of_week) VALUES
  ('00000000-0000-0000-0000-0000000000c1', 'Read', 2), ('00000000-0000-0000-0000-0000000000c1', 'Secret', 2);
SELECT fr.expect_count('a day added later follows its habit', 'SELECT 1 FROM public.weekly_rhythm_tasks WHERE shared', 2);
SELECT fr.expect_ok('Ada makes a promise', $$INSERT INTO public.friend_promises (user_id, body) VALUES (auth.uid(), 'I read daily or I buy lunch')$$);

SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT fr.expect_count('Ben sees the shared habit', $$SELECT 1 FROM public.friend_habits WHERE title = 'Read'$$, 2);
SELECT fr.expect_count('and never the unshared one', $$SELECT 1 FROM public.friend_habits WHERE title <> 'Read'$$, 0);
SELECT fr.expect_count('and only its ticks', 'SELECT 1 FROM public.friend_habit_logs', 1);
SELECT fr.expect_error('proof notes are not offered', 'SELECT proof_note FROM public.friend_habit_logs', 'does not exist');
SELECT fr.expect_count('the real habit tables stay closed',
  'SELECT id FROM public.weekly_rhythm_tasks UNION ALL SELECT id FROM public.weekly_rhythm_logs UNION ALL SELECT id FROM public.weekly_rhythm_templates', 0);
SELECT fr.expect_error('views are read-only', $$UPDATE public.friend_habits SET title = 'x'$$, 'permission denied|cannot update');
SELECT fr.expect_error('views cannot delete', 'DELETE FROM public.friend_habit_logs', 'permission denied|cannot delete');
SELECT fr.expect_count('Ben reads the promise', 'SELECT 1 FROM public.friend_promises', 1);
UPDATE public.friend_promises SET body = 'hacked';
DELETE FROM public.friend_promises;

-- ---------------------------------------------------------------- cheers and nudges
SELECT fr.expect_ok('Ben nudges Ada', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES (auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'nudge', 'Still time to read', current_date)$$);
SELECT fr.expect_error('one nudge a day', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES (auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'nudge', 'again', current_date)$$, 'duplicate key');
SELECT fr.expect_error('no nudges dated ahead', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES (auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'nudge', 'again', current_date + 5)$$, 'row-level security');
SELECT fr.expect_error('no writing in someone else''s name', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES ('00000000-0000-0000-0000-0000000000a1', auth.uid(), 'cheer', 'x', current_date)$$, 'row-level security');
SELECT fr.expect_ok('an old cheer sent late is kept', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES (auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'cheer', 'late', current_date - 4)$$);

SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a3');
SELECT fr.expect_count('a workspace mate who is not a friend sees nothing',
  'SELECT id FROM public.friend_habits UNION ALL SELECT id FROM public.friend_habit_logs UNION ALL SELECT id FROM public.friend_notes UNION ALL SELECT id FROM public.friend_promises', 0);

SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a1');
SELECT fr.expect_count('Ada hears the nudge', $$SELECT 1 FROM public.notifications WHERE type = 'nudge' AND body = 'Still time to read'$$, 1);
SELECT fr.expect_count('but not the stale cheer', $$SELECT 1 FROM public.notifications WHERE type = 'cheer'$$, 0);
SELECT fr.expect_count('nobody else could change her promise', $$SELECT 1 FROM public.friend_promises WHERE body LIKE 'I read%'$$, 1);

-- ---------------------------------------------------------------- leaving
DELETE FROM public.friendships;
SELECT fr.as_admin(); SELECT fr.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT fr.expect_count('Ben sees nothing once Ada leaves',
  'SELECT id FROM public.friendships UNION ALL SELECT id FROM public.friend_habits UNION ALL SELECT id FROM public.friend_habit_logs UNION ALL SELECT id FROM public.friend_promises', 0);
SELECT fr.expect_error('and cannot write to her', $$INSERT INTO public.friend_notes (from_id, to_id, kind, body, note_date) VALUES (auth.uid(), '00000000-0000-0000-0000-0000000000a1', 'cheer', 'hey', current_date)$$, 'row-level security');

SELECT fr.as_admin();
SET LOCAL ROLE anon;
SELECT fr.expect_error('signed-out visitors get nothing', 'SELECT 1 FROM public.friend_habits', 'permission denied');
RESET ROLE;
SELECT fr.as_user('00000000-0000-0000-0000-0000000000a2');
SELECT public.delete_my_account();
SELECT fr.as_admin();
SELECT fr.expect_count('deleting an account takes its notes along', 'SELECT 1 FROM public.friend_notes', 0);
ROLLBACK;
