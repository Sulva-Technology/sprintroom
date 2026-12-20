-- Native push for the SprintRoom mobile app (mobile/, Expo).
--
-- 1. mobile_push_tokens: one row per device, holding its Expo push token.
--    Clients never write the table directly; they call
--    register_mobile_push_token(), which also moves a token off any other
--    account (a phone that changed hands must stop getting the old inbox).
-- 2. notifications.mobile_pushed_at: set by the send-mobile-push edge function
--    once a notification has been delivered to the recipient's phones, so each
--    inbox row is pushed at most once.

CREATE TABLE IF NOT EXISTS public.mobile_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mobile_push_tokens_user_idx ON public.mobile_push_tokens (user_id);

ALTER TABLE public.mobile_push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Push tokens readable by owner" ON public.mobile_push_tokens;
CREATE POLICY "Push tokens readable by owner" ON public.mobile_push_tokens
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Push tokens deletable by owner" ON public.mobile_push_tokens;
CREATE POLICY "Push tokens deletable by owner" ON public.mobile_push_tokens
  FOR DELETE USING (user_id = auth.uid());
-- No INSERT/UPDATE policy: writes go through register_mobile_push_token().

CREATE OR REPLACE FUNCTION public.register_mobile_push_token(p_token text, p_platform text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$' THEN
    RAISE EXCEPTION 'Invalid Expo push token' USING ERRCODE = '22023';
  END IF;
  IF p_platform NOT IN ('ios', 'android') THEN
    RAISE EXCEPTION 'Invalid platform' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.mobile_push_tokens (user_id, token, platform)
  VALUES (caller, p_token, p_platform)
  ON CONFLICT (token) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        platform = EXCLUDED.platform,
        updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.register_mobile_push_token(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.register_mobile_push_token(text, text) TO authenticated;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS mobile_pushed_at timestamptz;
CREATE INDEX IF NOT EXISTS notifications_mobile_unpushed_idx
  ON public.notifications (created_at)
  WHERE mobile_pushed_at IS NULL;
