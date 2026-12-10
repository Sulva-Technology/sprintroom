-- Saved views: a named combination of layout + filters that a person can come back to.
--
-- Visibility: a view is private to its creator unless `shared`, in which case every member of the
-- workspace sees it. Anyone who can see a project may keep private views (a viewer can still build
-- themselves a useful lens); sharing one with the team needs edit rights.
-- Only the creator or a workspace admin may change or delete a view; nobody can re-home or re-author one.
-- The config is deliberately loose JSON (the app drops references to labels/cycles/people that no longer
-- exist when it applies a view) so the database only guards its shape and size, not its meaning.

CREATE TABLE IF NOT EXISTS public.saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  shared boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES auth.users(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saved_views_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT saved_views_config_object CHECK (jsonb_typeof(config) = 'object'),
  CONSTRAINT saved_views_config_size CHECK (pg_column_size(config) <= 4000)
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_views_owner_name_idx
  ON public.saved_views (project_id, created_by, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS saved_views_project_idx ON public.saved_views (project_id);

CREATE OR REPLACE FUNCTION public.prepare_saved_view()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  project_workspace uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'A saved view cannot be moved to another project or author' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT workspace_id INTO project_workspace FROM public.projects WHERE id = NEW.project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found' USING ERRCODE = '23503';
  END IF;
  -- Derived, never trusted from the client (same rule as tasks.workspace_id).
  NEW.workspace_id := project_workspace;
  NEW.name := btrim(NEW.name);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prepare_saved_view ON public.saved_views;
CREATE TRIGGER prepare_saved_view
  BEFORE INSERT OR UPDATE ON public.saved_views
  FOR EACH ROW EXECUTE FUNCTION public.prepare_saved_view();

ALTER TABLE public.saved_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Saved views visible to creator or, when shared, to members" ON public.saved_views;
CREATE POLICY "Saved views visible to creator or, when shared, to members" ON public.saved_views
  FOR SELECT USING (is_workspace_member(workspace_id) AND (shared OR created_by = auth.uid()));

DROP POLICY IF EXISTS "Saved views creatable by members, shared ones by editors" ON public.saved_views;
CREATE POLICY "Saved views creatable by members, shared ones by editors" ON public.saved_views
  FOR INSERT WITH CHECK (
    created_by = auth.uid()
    AND is_workspace_member(workspace_id)
    AND (NOT shared OR is_workspace_editor(workspace_id))
  );

DROP POLICY IF EXISTS "Saved views changeable by creator or admin" ON public.saved_views;
CREATE POLICY "Saved views changeable by creator or admin" ON public.saved_views
  FOR UPDATE
  USING (is_workspace_member(workspace_id) AND (created_by = auth.uid() OR is_workspace_admin(workspace_id)))
  WITH CHECK (
    is_workspace_member(workspace_id)
    AND (created_by = auth.uid() OR is_workspace_admin(workspace_id))
    AND (NOT shared OR is_workspace_editor(workspace_id))
  );

DROP POLICY IF EXISTS "Saved views removable by creator or admin" ON public.saved_views;
CREATE POLICY "Saved views removable by creator or admin" ON public.saved_views
  FOR DELETE USING (is_workspace_member(workspace_id) AND (created_by = auth.uid() OR is_workspace_admin(workspace_id)));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'saved_views') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.saved_views;
  END IF;
END $$;
