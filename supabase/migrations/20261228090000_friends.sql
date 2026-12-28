-- Friends who keep each other accountable.
--
-- Two people pair up with a one-time code, in or out of the same workspace.
-- A friend sees the habits their owner chose to share (title, days, ticks) and
-- the owner's promise. Never tasks, notes, unshared habits or anything else.
--
--   friendships        one row per pair; either side can delete it
--   friend_codes       open invitations; only the functions below touch them
--   friend_notes       cheers and nudges, one of each per friend per day
--   friend_promises    one per person: "I will..., and if I miss twice..."
--   friend_habits      view: what my friends share with me
--   friend_habit_logs  view: their ticks on those habits

CREATE TABLE IF NOT EXISTS public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> friend_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
  ON public.friendships (least(user_id, friend_id), greatest(user_id, friend_id));
CREATE INDEX IF NOT EXISTS friendships_user_idx ON public.friendships (user_id);
CREATE INDEX IF NOT EXISTS friendships_friend_idx ON public.friendships (friend_id);

CREATE TABLE IF NOT EXISTS public.friend_codes (
  code text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE INDEX IF NOT EXISTS friend_codes_user_idx ON public.friend_codes (user_id);

CREATE TABLE IF NOT EXISTS public.friend_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  to_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('cheer', 'nudge')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 200),
  -- The sender's own calendar day: one cheer and one nudge per friend per day.
  note_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (from_id, to_id, kind, note_date)
);
CREATE INDEX IF NOT EXISTS friend_notes_to_idx ON public.friend_notes (to_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.friend_promises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS set_friend_promises_updated_at ON public.friend_promises;
CREATE TRIGGER set_friend_promises_updated_at BEFORE UPDATE ON public.friend_promises
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Is the caller friends with `other`? Only ever answers about the caller.
CREATE OR REPLACE FUNCTION public.is_my_friend(other uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE (f.user_id = auth.uid() AND f.friend_id = other)
       OR (f.friend_id = auth.uid() AND f.user_id = other)
  );
$$;
REVOKE ALL ON FUNCTION public.is_my_friend(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_my_friend(uuid) TO authenticated;

-- ---------------------------------------------------------------- who can do what

ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friend_codes ENABLE ROW LEVEL SECURITY; -- no policies: functions only
ALTER TABLE public.friend_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friend_promises ENABLE ROW LEVEL SECURITY;

-- No INSERT policy: a friendship only comes from join_friend().
DROP POLICY IF EXISTS "Friendships readable by either friend" ON public.friendships;
CREATE POLICY "Friendships readable by either friend" ON public.friendships
  FOR SELECT USING (auth.uid() IN (user_id, friend_id));
DROP POLICY IF EXISTS "Friendships ended by either friend" ON public.friendships;
CREATE POLICY "Friendships ended by either friend" ON public.friendships
  FOR DELETE USING (auth.uid() IN (user_id, friend_id));

DROP POLICY IF EXISTS "Friend notes readable by both sides" ON public.friend_notes;
CREATE POLICY "Friend notes readable by both sides" ON public.friend_notes
  FOR SELECT USING (auth.uid() IN (from_id, to_id));
DROP POLICY IF EXISTS "Friend notes sent to friends only" ON public.friend_notes;
CREATE POLICY "Friend notes sent to friends only" ON public.friend_notes
  FOR INSERT WITH CHECK (from_id = auth.uid() AND public.is_my_friend(to_id) AND note_date <= current_date + 1);

DROP POLICY IF EXISTS "Promises managed by their owner" ON public.friend_promises;
CREATE POLICY "Promises managed by their owner" ON public.friend_promises
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Promises readable by friends" ON public.friend_promises;
CREATE POLICY "Promises readable by friends" ON public.friend_promises
  FOR SELECT USING (public.is_my_friend(user_id));

-- ---------------------------------------------------------------- pairing up

-- A one-time code to send to a friend. 40 random bits, no look-alike letters.
CREATE OR REPLACE FUNCTION public.create_friend_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller uuid := auth.uid();
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  raw bytea := uuid_send(gen_random_uuid());
  fresh text := '';
  i int;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.friend_codes WHERE expires_at < now();
  IF (SELECT count(*) FROM public.friend_codes WHERE user_id = caller) >= 20 THEN
    RAISE EXCEPTION 'You have 20 codes waiting to be used. Share one of those first.' USING ERRCODE = 'P0001';
  END IF;
  -- Bytes 6 and 8 of a random uuid are partly fixed, so skip them.
  FOREACH i IN ARRAY ARRAY[0, 1, 2, 3, 4, 5, 9, 10] LOOP
    fresh := fresh || substr(letters, get_byte(raw, i) % 32 + 1, 1);
  END LOOP;
  INSERT INTO public.friend_codes (code, user_id) VALUES (fresh, caller);
  RETURN substr(fresh, 1, 4) || '-' || substr(fresh, 5);
END;
$$;
REVOKE ALL ON FUNCTION public.create_friend_code() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_friend_code() TO authenticated;

-- Use a friend's code. Returns the friend's user id. Each code works once.
CREATE OR REPLACE FUNCTION public.join_friend(p_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller uuid := auth.uid();
  wanted text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  owner uuid;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT c.user_id INTO owner FROM public.friend_codes c
  WHERE c.code = wanted AND c.expires_at > now()
  FOR UPDATE;
  IF owner IS NULL THEN
    RAISE EXCEPTION 'That code is wrong, already used or more than 7 days old. Ask your friend for a new one.' USING ERRCODE = 'P0001';
  END IF;
  IF owner = caller THEN
    RAISE EXCEPTION 'That is your own code. Send it to a friend.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.friendships (user_id, friend_id) VALUES (owner, caller)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.notifications (user_id, actor_id, type) VALUES (owner, caller, 'friend_joined');
  END IF;
  DELETE FROM public.friend_codes WHERE code = wanted;
  RETURN owner;
END;
$$;
REVOKE ALL ON FUNCTION public.join_friend(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_friend(text) TO authenticated;

-- ---------------------------------------------------------------- sharing habits

-- Off until the owner turns it on, habit by habit.
ALTER TABLE public.weekly_rhythm_tasks ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;

-- A habit is one row per weekday, so a day added later follows the others.
CREATE OR REPLACE FUNCTION public.share_new_habit_day()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT NEW.shared THEN
    NEW.shared := EXISTS (
      SELECT 1 FROM public.weekly_rhythm_tasks t
      WHERE t.template_id = NEW.template_id AND t.title = NEW.title AND t.shared
    );
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trigger_share_new_habit_day ON public.weekly_rhythm_tasks;
CREATE TRIGGER trigger_share_new_habit_day
  BEFORE INSERT ON public.weekly_rhythm_tasks
  FOR EACH ROW EXECUTE FUNCTION public.share_new_habit_day();

-- Views run as their owner on purpose: they hand friends chosen columns of
-- chosen rows, which row-level security alone can't do (it would also expose
-- descriptions and proof notes). Read-only for signed-in users.
CREATE OR REPLACE VIEW public.friend_habits WITH (security_barrier = true) AS
  SELECT t.id, r.user_id, t.template_id, t.title, t.day_of_week, t.created_at
  FROM public.weekly_rhythm_tasks t
  JOIN public.weekly_rhythm_templates r ON r.id = t.template_id
  JOIN public.friendships f
    ON (f.user_id = auth.uid() AND f.friend_id = r.user_id)
    OR (f.friend_id = auth.uid() AND f.user_id = r.user_id)
  WHERE t.shared;

CREATE OR REPLACE VIEW public.friend_habit_logs WITH (security_barrier = true) AS
  SELECT l.id, l.user_id, l.rhythm_task_id, l.completed_at
  FROM public.weekly_rhythm_logs l
  JOIN public.friend_habits h ON h.id = l.rhythm_task_id AND h.user_id = l.user_id;

REVOKE ALL ON public.friend_habits, public.friend_habit_logs FROM public, anon, authenticated;
GRANT SELECT ON public.friend_habits, public.friend_habit_logs TO authenticated;

-- ---------------------------------------------------------------- the inbox

-- Friends don't need to share a workspace, so these rows have none.
ALTER TABLE public.notifications ALTER COLUMN workspace_id DROP NOT NULL;
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('assigned', 'comment', 'blocked', 'cheer', 'nudge', 'friend_joined'));

CREATE OR REPLACE FUNCTION public.notify_friend_note()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Written offline and sent days later: keep it, but don't ring about it.
  IF NEW.note_date >= current_date - 1 THEN
    INSERT INTO public.notifications (user_id, actor_id, type, body)
    VALUES (NEW.to_id, NEW.from_id, NEW.kind, NEW.body);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trigger_notify_friend_note ON public.friend_notes;
CREATE TRIGGER trigger_notify_friend_note
  AFTER INSERT ON public.friend_notes
  FOR EACH ROW EXECUTE FUNCTION public.notify_friend_note();

-- Tell the API about the new tables straight away.
NOTIFY pgrst, 'reload schema';
