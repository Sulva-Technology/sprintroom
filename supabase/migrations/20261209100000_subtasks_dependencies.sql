-- Subtasks (one level deep) and task dependencies ("blocked by").

-- ---------------------------------------------------------------------------
-- 1. Subtasks: tasks.parent_id
-- ---------------------------------------------------------------------------
-- A subtask is an ordinary task row, so every existing tasks policy, trigger,
-- notification and realtime subscription applies to it unchanged. Deleting a
-- parent deletes its subtasks.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS tasks_parent_id_idx ON public.tasks (parent_id) WHERE parent_id IS NOT NULL;

-- Runs as the caller (no SECURITY DEFINER): the parent lookup goes through RLS, so
-- a parent in a workspace the caller cannot see is reported as "not found".
CREATE OR REPLACE FUNCTION public.enforce_task_parent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  parent_row record;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'A task cannot be its own parent' USING ERRCODE = '23514';
  END IF;

  SELECT project_id, parent_id INTO parent_row FROM public.tasks WHERE id = NEW.parent_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent task not found' USING ERRCODE = '23503';
  END IF;

  IF parent_row.project_id IS DISTINCT FROM NEW.project_id THEN
    RAISE EXCEPTION 'A subtask must be in the same project as its parent' USING ERRCODE = '23514';
  END IF;

  IF parent_row.parent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Subtasks cannot have their own subtasks' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (SELECT 1 FROM public.tasks WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'A task that has subtasks cannot become a subtask' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_task_parent ON public.tasks;
CREATE TRIGGER enforce_task_parent
  BEFORE INSERT OR UPDATE OF parent_id, project_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_task_parent();

-- ---------------------------------------------------------------------------
-- 2. Dependencies: task_id is blocked by depends_on_id
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  depends_on_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_dependencies_no_self CHECK (task_id <> depends_on_id),
  CONSTRAINT task_dependencies_unique UNIQUE (task_id, depends_on_id)
);
CREATE INDEX IF NOT EXISTS task_dependencies_depends_on_idx ON public.task_dependencies (depends_on_id);

-- workspace_id is derived from the task, never trusted from the client (same
-- rule as tasks.workspace_id). Both ends must live in one workspace, and an edge
-- that would close a loop is rejected: a cycle means nothing could ever start.
CREATE OR REPLACE FUNCTION public.enforce_task_dependency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  task_workspace uuid;
  dep_workspace uuid;
BEGIN
  -- Checked here too because this BEFORE trigger fires ahead of the CHECK constraint,
  -- and a self-reference would otherwise surface as a confusing "loop" error.
  IF NEW.task_id = NEW.depends_on_id THEN
    RAISE EXCEPTION 'A task cannot depend on itself' USING ERRCODE = '23514';
  END IF;

  SELECT workspace_id INTO task_workspace FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found' USING ERRCODE = '23503';
  END IF;

  SELECT workspace_id INTO dep_workspace FROM public.tasks WHERE id = NEW.depends_on_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prerequisite task not found' USING ERRCODE = '23503';
  END IF;

  IF task_workspace IS DISTINCT FROM dep_workspace THEN
    RAISE EXCEPTION 'Tasks must be in the same workspace' USING ERRCODE = '23514';
  END IF;

  NEW.workspace_id := task_workspace;

  -- Follow "depends on" edges from the prerequisite; reaching NEW.task_id means a loop.
  -- UNION (not UNION ALL) de-duplicates, so the walk terminates even on dirty data.
  IF EXISTS (
    WITH RECURSIVE chain(id) AS (
      SELECT NEW.depends_on_id
      UNION
      SELECT d.depends_on_id FROM public.task_dependencies d JOIN chain c ON d.task_id = c.id
    )
    SELECT 1 FROM chain WHERE id = NEW.task_id
  ) THEN
    RAISE EXCEPTION 'This dependency would create a loop' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_task_dependency ON public.task_dependencies;
CREATE TRIGGER enforce_task_dependency
  BEFORE INSERT ON public.task_dependencies
  FOR EACH ROW EXECUTE FUNCTION public.enforce_task_dependency();

ALTER TABLE public.task_dependencies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Dependencies viewable by members" ON public.task_dependencies;
CREATE POLICY "Dependencies viewable by members" ON public.task_dependencies
  FOR SELECT USING (is_workspace_member(workspace_id));

-- workspace_id is overwritten by the trigger before this check runs.
DROP POLICY IF EXISTS "Dependencies creatable by editors" ON public.task_dependencies;
CREATE POLICY "Dependencies creatable by editors" ON public.task_dependencies
  FOR INSERT WITH CHECK (is_workspace_editor(workspace_id));

DROP POLICY IF EXISTS "Dependencies removable by editors" ON public.task_dependencies;
CREATE POLICY "Dependencies removable by editors" ON public.task_dependencies
  FOR DELETE USING (is_workspace_editor(workspace_id));
-- No UPDATE policy: an edge is created or removed, never edited.

-- ---------------------------------------------------------------------------
-- 3. Realtime (idempotent, same pattern as 20261008090100)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'task_dependencies'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_dependencies;
  END IF;
END $$;
