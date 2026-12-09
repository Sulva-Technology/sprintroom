-- Custom fields: workspace-level field definitions + a typed value per (task, field).
--
-- Why the database validates values: the app is only one client. A value must match its field's
-- type no matter who writes it, so the trigger below is the authority and the TypeScript
-- validator mirrors it for friendly messages.
--   text      jsonb string, 1..500 chars
--   number    jsonb number (finite)
--   dropdown  jsonb string that is one of the field's options
--   checkbox  jsonb boolean
--   date      jsonb string 'YYYY-MM-DD' that is a real calendar date
-- Definitions are managed by workspace admins; values are written by editors. A field's type
-- never changes after creation (existing values would silently become invalid).

CREATE TABLE IF NOT EXISTS public.custom_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  field_type text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT custom_fields_type CHECK (field_type IN ('text', 'number', 'dropdown', 'checkbox', 'date')),
  CONSTRAINT custom_fields_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT custom_fields_options_array CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) <= 25)
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_workspace_name_idx ON public.custom_fields (workspace_id, lower(btrim(name)));

CREATE OR REPLACE FUNCTION public.validate_custom_field()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  opt jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.field_type IS DISTINCT FROM OLD.field_type THEN
    RAISE EXCEPTION 'A field''s type cannot be changed' USING ERRCODE = '23514';
  END IF;

  IF NEW.field_type = 'dropdown' THEN
    IF jsonb_array_length(NEW.options) = 0 THEN
      RAISE EXCEPTION 'A dropdown needs at least one option' USING ERRCODE = '23514';
    END IF;
    FOR opt IN SELECT * FROM jsonb_array_elements(NEW.options) LOOP
      IF jsonb_typeof(opt) <> 'string' OR char_length(btrim(opt #>> '{}')) NOT BETWEEN 1 AND 50 THEN
        RAISE EXCEPTION 'Dropdown options must be 1 to 50 characters' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    IF (SELECT count(DISTINCT lower(btrim(o #>> '{}'))) FROM jsonb_array_elements(NEW.options) o) <> jsonb_array_length(NEW.options) THEN
      RAISE EXCEPTION 'Dropdown options must be unique' USING ERRCODE = '23514';
    END IF;
  ELSIF jsonb_array_length(NEW.options) > 0 THEN
    RAISE EXCEPTION 'Only dropdown fields have options' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_custom_field ON public.custom_fields;
CREATE TRIGGER validate_custom_field
  BEFORE INSERT OR UPDATE ON public.custom_fields
  FOR EACH ROW EXECUTE FUNCTION public.validate_custom_field();

CREATE TABLE IF NOT EXISTS public.task_custom_values (
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  field_id uuid NOT NULL REFERENCES public.custom_fields(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES auth.users(id) DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, field_id)
);
CREATE INDEX IF NOT EXISTS task_custom_values_field_idx ON public.task_custom_values (field_id);

CREATE OR REPLACE FUNCTION public.validate_task_custom_value()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  task_workspace uuid;
  f public.custom_fields%ROWTYPE;
BEGIN
  SELECT workspace_id INTO task_workspace FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found' USING ERRCODE = '23503';
  END IF;

  SELECT * INTO f FROM public.custom_fields WHERE id = NEW.field_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Field not found' USING ERRCODE = '23503';
  END IF;

  IF f.workspace_id IS DISTINCT FROM task_workspace THEN
    RAISE EXCEPTION 'Field and task must be in the same workspace' USING ERRCODE = '23514';
  END IF;
  NEW.workspace_id := task_workspace;
  NEW.updated_at := now();
  NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);

  CASE f.field_type
    WHEN 'text' THEN
      IF jsonb_typeof(NEW.value) <> 'string' OR char_length(NEW.value #>> '{}') NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'Text must be 1 to 500 characters' USING ERRCODE = '23514';
      END IF;
    WHEN 'number' THEN
      IF jsonb_typeof(NEW.value) <> 'number' THEN
        RAISE EXCEPTION 'Value must be a number' USING ERRCODE = '23514';
      END IF;
    WHEN 'dropdown' THEN
      IF jsonb_typeof(NEW.value) <> 'string' OR NOT (f.options @> jsonb_build_array(NEW.value)) THEN
        RAISE EXCEPTION 'Value must be one of the field''s options' USING ERRCODE = '23514';
      END IF;
    WHEN 'checkbox' THEN
      IF jsonb_typeof(NEW.value) <> 'boolean' THEN
        RAISE EXCEPTION 'Value must be true or false' USING ERRCODE = '23514';
      END IF;
    WHEN 'date' THEN
      IF jsonb_typeof(NEW.value) <> 'string' OR (NEW.value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'Date must be YYYY-MM-DD' USING ERRCODE = '23514';
      END IF;
      BEGIN
        IF to_char(to_date(NEW.value #>> '{}', 'YYYY-MM-DD'), 'YYYY-MM-DD') <> (NEW.value #>> '{}') THEN
          RAISE EXCEPTION 'Date must be a real calendar date' USING ERRCODE = '23514';
        END IF;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
        RAISE EXCEPTION 'Date must be a real calendar date' USING ERRCODE = '23514';
      END;
  END CASE;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_task_custom_value ON public.task_custom_values;
CREATE TRIGGER validate_task_custom_value
  BEFORE INSERT OR UPDATE ON public.task_custom_values
  FOR EACH ROW EXECUTE FUNCTION public.validate_task_custom_value();

-- Removing a dropdown option must not leave tasks holding a value the field no longer offers.
CREATE OR REPLACE FUNCTION public.prune_removed_dropdown_values()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.field_type = 'dropdown' AND NEW.options IS DISTINCT FROM OLD.options THEN
    DELETE FROM public.task_custom_values v
    WHERE v.field_id = NEW.id AND NOT (NEW.options @> jsonb_build_array(v.value));
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS prune_removed_dropdown_values ON public.custom_fields;
CREATE TRIGGER prune_removed_dropdown_values
  AFTER UPDATE OF options ON public.custom_fields
  FOR EACH ROW EXECUTE FUNCTION public.prune_removed_dropdown_values();

ALTER TABLE public.custom_fields ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Custom fields viewable by members" ON public.custom_fields;
CREATE POLICY "Custom fields viewable by members" ON public.custom_fields
  FOR SELECT USING (is_workspace_member(workspace_id));
DROP POLICY IF EXISTS "Custom fields creatable by admins" ON public.custom_fields;
CREATE POLICY "Custom fields creatable by admins" ON public.custom_fields
  FOR INSERT WITH CHECK (is_workspace_admin(workspace_id));
DROP POLICY IF EXISTS "Custom fields editable by admins" ON public.custom_fields;
CREATE POLICY "Custom fields editable by admins" ON public.custom_fields
  FOR UPDATE USING (is_workspace_admin(workspace_id)) WITH CHECK (is_workspace_admin(workspace_id));
DROP POLICY IF EXISTS "Custom fields removable by admins" ON public.custom_fields;
CREATE POLICY "Custom fields removable by admins" ON public.custom_fields
  FOR DELETE USING (is_workspace_admin(workspace_id));

ALTER TABLE public.task_custom_values ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Custom values viewable by members" ON public.task_custom_values;
CREATE POLICY "Custom values viewable by members" ON public.task_custom_values
  FOR SELECT USING (is_workspace_member(workspace_id));
-- workspace_id is overwritten by the validation trigger before these checks run.
DROP POLICY IF EXISTS "Custom values creatable by editors" ON public.task_custom_values;
CREATE POLICY "Custom values creatable by editors" ON public.task_custom_values
  FOR INSERT WITH CHECK (is_workspace_editor(workspace_id));
DROP POLICY IF EXISTS "Custom values editable by editors" ON public.task_custom_values;
CREATE POLICY "Custom values editable by editors" ON public.task_custom_values
  FOR UPDATE USING (is_workspace_editor(workspace_id)) WITH CHECK (is_workspace_editor(workspace_id));
DROP POLICY IF EXISTS "Custom values removable by editors" ON public.task_custom_values;
CREATE POLICY "Custom values removable by editors" ON public.task_custom_values
  FOR DELETE USING (is_workspace_editor(workspace_id));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['custom_fields', 'task_custom_values'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
