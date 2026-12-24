-- Hourly rhythm nudges become opt-in.
--
-- They were on for everyone by default: up to 13 notifications a day, which
-- people learn to ignore. Nobody chose that, so existing accounts are switched
-- off too. Anyone who wants them turns them on in Settings > Reminders. A
-- habit's own reminder time is separate and keeps working.
ALTER TABLE public.profiles ALTER COLUMN rhythm_nudges_enabled SET DEFAULT false;
UPDATE public.profiles SET rhythm_nudges_enabled = false WHERE rhythm_nudges_enabled;
