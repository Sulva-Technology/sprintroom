-- @mentions in comments.
--
-- A comment mentions someone with the token  @[Name](user:<uuid>)  (see lib/tasks/mentions.ts, which owns the
-- pattern; the regular expression below must stay in step with it). The trigger notifies each distinct mentioned
-- person ONCE with type 'mention'. The people who would otherwise get a plain 'comment' notification (task owner and
-- creator) are skipped if they were mentioned, so nobody is pinged twice for one comment.
--
-- Safety: the token is client-supplied, so it is not trusted. notify_recipients() already drops the author and anyone
-- who is not a member of the task's workspace, which means a forged token for an outsider (or a made-up uuid) does
-- nothing. At most 20 people are notified per comment, so a pasted wall of tokens cannot become a spam cannon.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check CHECK (type IN ('assigned', 'comment', 'blocked', 'mention'));

-- New comments are bounded; NOT VALID so existing (possibly longer) rows do not block the migration.
ALTER TABLE public.task_comments DROP CONSTRAINT IF EXISTS task_comments_content_length;
ALTER TABLE public.task_comments
  ADD CONSTRAINT task_comments_content_length CHECK (char_length(content) BETWEEN 1 AND 4000) NOT VALID;

CREATE OR REPLACE FUNCTION public.notify_task_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  t record;
  mentioned uuid[];
  plain text;
BEGIN
  SELECT id, owner_id, created_by, workspace_id INTO t FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Tokens shown as "@Name" in the inbox instead of raw markup.
  plain := regexp_replace(NEW.content, '@\[([^\]\[\n]{1,80})\]\(user:[0-9a-fA-F-]{36}\)', '@\1', 'g');

  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO mentioned
  FROM (
    SELECT DISTINCT lower(m[1])::uuid AS id
    FROM regexp_matches(
      NEW.content,
      '@\[[^\]\[\n]{1,80}\]\(user:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)',
      'g'
    ) AS m
    LIMIT 20
  ) s;

  IF cardinality(mentioned) > 0 THEN
    PERFORM public.notify_recipients(mentioned, t.workspace_id, t.id, NEW.user_id, 'mention', plain);
  END IF;

  PERFORM public.notify_recipients(
    ARRAY(SELECT x FROM unnest(ARRAY[t.owner_id, t.created_by]) AS x WHERE x IS NOT NULL AND NOT (x = ANY (mentioned))),
    t.workspace_id, t.id, NEW.user_id, 'comment', plain
  );
  RETURN NEW;
END;
$$;
