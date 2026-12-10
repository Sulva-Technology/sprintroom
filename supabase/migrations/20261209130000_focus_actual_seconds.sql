-- Record how long a focus session was actually worked, not just how long it was planned for.
--
-- Before this, ending a 25-minute session after 2 minutes stored duration_minutes = 25 and counted a full
-- pomodoro, inflating focus stats and the task's time total. actual_seconds is written when the session
-- completes (or when "End early" stops the clock); NULL means "not measured" (every older row).
--
-- A session now counts as a pomodoro only if at least half its planned time was worked. Rows without a
-- measurement keep the old behaviour, so nothing already recorded changes.

ALTER TABLE public.focus_sessions ADD COLUMN IF NOT EXISTS actual_seconds integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'focus_sessions_actual_seconds_nonneg') THEN
    ALTER TABLE public.focus_sessions ADD CONSTRAINT focus_sessions_actual_seconds_nonneg CHECK (actual_seconds IS NULL OR actual_seconds >= 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.process_focus_session_completion() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'completed' AND (TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.status <> 'completed')) THEN
    IF NEW.task_id IS NOT NULL
       AND (NEW.actual_seconds IS NULL OR NEW.actual_seconds >= NEW.duration_minutes * 60 * 0.5) THEN
      UPDATE public.tasks
      SET completed_pomodoros = completed_pomodoros + 1
      WHERE id = NEW.task_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
