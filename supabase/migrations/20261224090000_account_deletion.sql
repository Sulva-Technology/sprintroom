-- Let people delete a workspace, and delete their own account, from the app.
-- (Both app stores require in-app account deletion.)
--
-- Before this migration neither worked at all:
--   * enforce_workspace_role_rules() refuses to remove the last owner, and it also
--     fired for the membership rows a workspace DELETE cascades to, so every
--     workspace delete failed with "A workspace must keep at least one owner".
--   * tasks, projects, cycles, labels... reference auth.users with no ON DELETE
--     action, so deleting a user who had ever created anything failed too.
--   * tasks, task_comments and focus_sessions reference their workspace/project the
--     same way, so a project with a single comment or focus session could not be
--     deleted either.

-- ---------------------------------------------------------------------------
-- 1. The last-owner guard must not block deleting the workspace itself
-- ---------------------------------------------------------------------------
-- Same function as 20260722120000 except for the marked early return.
CREATE OR REPLACE FUNCTION public.enforce_workspace_role_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor_is_owner boolean;
  owner_exists boolean;
  remaining_owners integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- NEW: during a cascade the parent workspace row is already gone. There is
    -- nothing left to own, so the guard does not apply.
    IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
      RETURN OLD;
    END IF;

    -- Never let the last owner be removed.
    IF OLD.role = 'owner' THEN
      SELECT count(*) INTO remaining_owners
      FROM public.workspace_members
      WHERE workspace_id = OLD.workspace_id AND role = 'owner' AND id <> OLD.id;

      IF remaining_owners = 0 THEN
        RAISE EXCEPTION 'A workspace must keep at least one owner';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  actor_is_owner := public.is_workspace_owner(NEW.workspace_id);

  -- Only an existing owner may grant the owner role. The very first owner
  -- (created with the workspace) is allowed through as a bootstrap.
  IF NEW.role = 'owner' AND COALESCE(OLD.role, '') <> 'owner' AND NOT actor_is_owner THEN
    SELECT EXISTS (
      SELECT 1 FROM public.workspace_members
      WHERE workspace_id = NEW.workspace_id AND role = 'owner'
    ) INTO owner_exists;

    IF owner_exists THEN
      RAISE EXCEPTION 'Only a workspace owner can grant the owner role';
    END IF;
  END IF;

  -- Demoting an owner requires being an owner, and must leave one behind.
  IF TG_OP = 'UPDATE' AND OLD.role = 'owner' AND NEW.role <> 'owner' THEN
    IF NOT actor_is_owner THEN
      RAISE EXCEPTION 'Only a workspace owner can change another owner''s role';
    END IF;

    SELECT count(*) INTO remaining_owners
    FROM public.workspace_members
    WHERE workspace_id = OLD.workspace_id AND role = 'owner' AND id <> OLD.id;

    IF remaining_owners = 0 THEN
      RAISE EXCEPTION 'A workspace must keep at least one owner';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Authorship columns: forget the author, keep the team's work
-- ---------------------------------------------------------------------------
-- financial_entries cascaded instead, which would erase a team's shared books
-- when the person who typed them in left. INSERT is still pinned to
-- created_by = auth.uid() by its RLS policy, so clients cannot send NULL.
ALTER TABLE public.financial_entries ALTER COLUMN created_by DROP NOT NULL;

-- Found by catalog lookup rather than by name: constraint names on the live
-- database are not guaranteed to match a fresh build.
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT c.conname, c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.connamespace = 'public'::regnamespace
      AND c.confrelid = 'auth.users'::regclass
      AND array_length(c.conkey, 1) = 1
      AND NOT a.attnotnull
      AND (
        c.confdeltype IN ('a', 'r')
        OR (c.conrelid = 'public.financial_entries'::regclass AND a.attname = 'created_by')
      )
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tbl, fk.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES auth.users(id) ON DELETE SET NULL',
      fk.tbl, fk.conname, fk.col
    );
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Content goes with its workspace / project
-- ---------------------------------------------------------------------------
-- Focus sessions outlive a deleted project (they are the person's own history);
-- everything else is meaningless without its parent.
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT c.conname, c.conrelid::regclass AS tbl, a.attname AS col, c.confrelid::regclass AS parent,
           CASE WHEN c.conrelid = 'public.focus_sessions'::regclass AND c.confrelid = 'public.projects'::regclass
                THEN 'SET NULL' ELSE 'CASCADE' END AS action
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.conrelid IN ('public.tasks'::regclass, 'public.task_comments'::regclass, 'public.focus_sessions'::regclass)
      AND c.confrelid IN ('public.workspaces'::regclass, 'public.projects'::regclass)
      AND array_length(c.conkey, 1) = 1
      AND c.confdeltype IN ('a', 'r')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.tbl, fk.conname);
    EXECUTE format(
      'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s(id) ON DELETE %s',
      fk.tbl, fk.conname, fk.col, fk.parent, fk.action
    );
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. delete_my_account()
-- ---------------------------------------------------------------------------
-- Takes no argument on purpose: a caller can only ever delete themselves.
--   * Workspaces nobody else uses are deleted with everything in them.
--   * Shared workspaces stay. If the caller is the only owner of one, they are
--     asked to hand it over (or delete it) first, so a team is never stranded.
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller uuid := auth.uid();
  caller_email text;
  stranded text;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  -- Lock the caller's workspaces so nobody can join one between the checks
  -- below and the delete (a new membership needs a key-share lock on this row).
  PERFORM 1
  FROM public.workspaces w
  WHERE w.id IN (SELECT workspace_id FROM public.workspace_members WHERE user_id = caller)
  ORDER BY w.id
  FOR UPDATE;

  SELECT string_agg(w.name, ', ' ORDER BY w.name) INTO stranded
  FROM public.workspaces w
  JOIN public.workspace_members me ON me.workspace_id = w.id AND me.user_id = caller AND me.role = 'owner'
  WHERE EXISTS (
      SELECT 1 FROM public.workspace_members o WHERE o.workspace_id = w.id AND o.user_id <> caller
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.workspace_members o
      WHERE o.workspace_id = w.id AND o.user_id <> caller AND o.role = 'owner'
    );
  IF stranded IS NOT NULL THEN
    RAISE EXCEPTION 'You are the only owner of: %. Make someone else an owner or delete the workspace first.', stranded
      USING ERRCODE = 'P0001';
  END IF;

  SELECT email INTO caller_email FROM auth.users WHERE id = caller;

  DELETE FROM public.workspaces w
  WHERE EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id = caller)
    AND NOT EXISTS (SELECT 1 FROM public.workspace_members m WHERE m.workspace_id = w.id AND m.user_id <> caller);

  DELETE FROM public.financial_entries WHERE created_by = caller AND visibility = 'personal';
  DELETE FROM public.workspace_invites WHERE lower(email) = lower(caller_email);

  -- Cascades to the profile, memberships, focus history, rhythms, inbox and push tokens.
  DELETE FROM auth.users WHERE id = caller;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

NOTIFY pgrst, 'reload schema';
