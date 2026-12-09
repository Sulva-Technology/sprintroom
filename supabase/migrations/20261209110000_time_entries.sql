-- Manual time tracking: "I spent 1h30m on this". Focus-session time is already
-- recorded in focus_sessions; this table is the other half, time spent away from the timer.
--
-- Rules enforced here, not in the app:
--   * minutes is 1..1440 (a day) - zero and negative entries are meaningless, huge ones are typos.
--   * workspace_id is derived from the task by a trigger (never trusted from the client).
--   * you can only log time as yourself, and only if you may edit the workspace (not a viewer).
--   * you can remove your own entries; workspace admins can remove anyone's.
--   * entries are immutable (no UPDATE): to correct one, delete and re-log, so history is honest.

CREATE TABLE IF NOT EXISTS public.time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  minutes integer NOT NULL,
  entry_date date NOT NULL DEFAULT current_date,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT time_entries_minutes_range CHECK (minutes BETWEEN 1 AND 1440),
  CONSTRAINT time_entries_note_length CHECK (note IS NULL OR char_length(note) <= 500)
);
CREATE INDEX IF NOT EXISTS time_entries_task_idx ON public.time_entries (task_id);
CREATE INDEX IF NOT EXISTS time_entries_workspace_user_date_idx ON public.time_entries (workspace_id, user_id, entry_date);

CREATE OR REPLACE FUNCTION public.set_time_entry_workspace()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  task_workspace uuid;
BEGIN
  SELECT workspace_id INTO task_workspace FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found' USING ERRCODE = '23503';
  END IF;
  NEW.workspace_id := task_workspace;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_time_entry_workspace ON public.time_entries;
CREATE TRIGGER set_time_entry_workspace
  BEFORE INSERT ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.set_time_entry_workspace();

ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Time entries viewable by members" ON public.time_entries;
CREATE POLICY "Time entries viewable by members" ON public.time_entries
  FOR SELECT USING (is_workspace_member(workspace_id));

-- workspace_id was overwritten by the trigger before this check runs.
DROP POLICY IF EXISTS "Time entries creatable by editors as themselves" ON public.time_entries;
CREATE POLICY "Time entries creatable by editors as themselves" ON public.time_entries
  FOR INSERT WITH CHECK (is_workspace_editor(workspace_id) AND user_id = auth.uid());

DROP POLICY IF EXISTS "Time entries removable by author or admin" ON public.time_entries;
CREATE POLICY "Time entries removable by author or admin" ON public.time_entries
  FOR DELETE USING (
    is_workspace_admin(workspace_id)
    OR (user_id = auth.uid() AND is_workspace_editor(workspace_id))
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'time_entries'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.time_entries;
  END IF;
END $$;
