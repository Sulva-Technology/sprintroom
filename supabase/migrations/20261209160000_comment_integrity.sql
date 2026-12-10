-- Comment integrity: a comment belongs to exactly one task, forever, and only people who can still edit may change it.
--
-- Found by writing denial tests against the live policies:
--   * INSERT checked the caller's workspace_id but never that task_id belongs to it, so a member of one workspace
--     could post onto another workspace's task (the notification trigger then pinged that task's owner: cross-tenant
--     spam, and an oracle for whether a task id exists).
--   * UPDATE had no WITH CHECK and no membership test, so an author could rewrite workspace_id/task_id (injecting
--     content into another workspace), and a demoted or removed member could keep editing old comments.
-- Fixes: the workspace/project are DERIVED from the task (as for tasks, time entries, saved views); task, author,
-- workspace and project are immutable; editing and deleting require current rights.
-- Admins can delete anyone's comment (moderation) but cannot rewrite someone else's words.

ALTER TABLE public.task_comments ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE OR REPLACE FUNCTION public.guard_task_comment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  t record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Runs with the caller's rights: a task they cannot see does not exist as far as they can tell.
    SELECT workspace_id, project_id INTO t FROM public.tasks WHERE id = NEW.task_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Task not found' USING ERRCODE = '23503';
    END IF;
    NEW.workspace_id := t.workspace_id;
    NEW.project_id := t.project_id;
    NEW.edited_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.task_id IS DISTINCT FROM OLD.task_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'A comment cannot be moved or re-attributed' USING ERRCODE = '23514';
  END IF;

  -- Only a change to the words counts as an edit; the client cannot set the marker itself.
  IF NEW.content IS DISTINCT FROM OLD.content THEN
    NEW.edited_at := now();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_task_comment ON public.task_comments;
CREATE TRIGGER guard_task_comment
  BEFORE INSERT OR UPDATE ON public.task_comments
  FOR EACH ROW EXECUTE FUNCTION public.guard_task_comment();

DROP POLICY IF EXISTS "Comments updatable by creator" ON public.task_comments;
DROP POLICY IF EXISTS "Comments editable by their author while an editor" ON public.task_comments;
CREATE POLICY "Comments editable by their author while an editor" ON public.task_comments
  FOR UPDATE
  USING (user_id = auth.uid() AND is_workspace_editor(workspace_id))
  WITH CHECK (user_id = auth.uid() AND is_workspace_editor(workspace_id));

DROP POLICY IF EXISTS "Comments deletable by creator or admin" ON public.task_comments;
DROP POLICY IF EXISTS "Comments deletable by their author or an admin" ON public.task_comments;
CREATE POLICY "Comments deletable by their author or an admin" ON public.task_comments
  FOR DELETE USING (
    is_workspace_member(workspace_id) AND (user_id = auth.uid() OR is_workspace_admin(workspace_id))
  );
