# Deploying SprintRoom

Run these in order. Replace `<REF>` with the Supabase project ref and `<DOMAIN>` with the production domain.

## 1. Database

```bash
npx supabase login
npx supabase link --project-ref <REF>
npx supabase db push
```

Push migrations **before** deploying the app: the app reads new columns (e.g. `tasks.cycle_id`) and tables (`cycles`, `notifications`, `labels`).

`db push` applies every migration not yet on the remote DB. Until it runs, role-based permissions, focus pause, scheduled-session auto-start and the realtime/search_path fixes are inactive.

## 2. Keys

Generate VAPID keys once:

```bash
npx web-push generate-vapid-keys
```

Edge function secrets (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically):

```bash
npx supabase secrets set CRON_SECRET=<random-long-string> NEXT_PUBLIC_VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:<you@domain>
```

Vercel → Project → Settings → Environment Variables (Production and Preview). Set every key in `.env.example`:
`NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY CRON_SECRET RESEND_API_KEY INVITE_EMAIL_FROM AUTH_EMAIL_FROM GEMINI_API_KEY NEXT_PUBLIC_VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT`.
Then redeploy.

## 3. Edge functions

```bash
npx supabase functions deploy rhythm-nudges
npx supabase functions deploy process-schedules
npx supabase functions deploy process-recurring-tasks
npx supabase functions deploy send-mobile-push
```

All four use `verify_jwt = false` (see `supabase/config.toml`). They authenticate with `Authorization: Bearer <CRON_SECRET>`.

## 4. Cron jobs (Supabase SQL editor)

Store the secret once (if it says the name already exists, use `vault.update_secret` instead):

```sql
select vault.create_secret('<CRON_SECRET>', 'CRON_SECRET');
```

Schedule the three jobs. Re-using a job name replaces the old job, which also fixes the broken `[PROJECT-REF]` job created by migration `20260505072722`:

```sql
select cron.schedule('process-recurring-tasks', '0 * * * *', $$
  select net.http_post(
    url := 'https://<REF>.supabase.co/functions/v1/process-recurring-tasks',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1)),
    body := '{}'::jsonb);
$$);

select cron.schedule('process-pomodoro-schedules', '* * * * *', $$
  select net.http_post(
    url := 'https://<REF>.supabase.co/functions/v1/process-schedules',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1)),
    body := '{}'::jsonb);
$$);

select cron.schedule('rhythm-nudges-hourly', '0 * * * *', $$
  select net.http_post(
    url := 'https://<REF>.supabase.co/functions/v1/rhythm-nudges',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1)),
    body := '{}'::jsonb);
$$);

select cron.schedule('send-mobile-push', '* * * * *', $$
  select net.http_post(
    url := 'https://<REF>.supabase.co/functions/v1/send-mobile-push',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'CRON_SECRET' limit 1)),
    body := '{}'::jsonb);
$$);

select jobname, schedule, active from cron.job order by jobname;
```

Expected: the four jobs above plus the DB-native jobs from migrations (`process-due-focus-schedules`, `rollover-ended-cycles`), all `active = true`.

### Mobile sign-up and password reset

The mobile app confirms accounts and resets passwords with a code from the
email, so nothing opens a browser. In the Supabase dashboard, under
Authentication → Emails → Templates, add this line to both **Confirm signup** and
**Reset password**:

```html
<p>Using the mobile app? Your code is <strong>{{ .Token }}</strong></p>
```

Keep the existing `{{ .ConfirmationURL }}` link: the web app still uses it.
Email needs custom SMTP in production, because Supabase's built-in sender is
heavily rate-limited.

Check it: create an account in the app; the email shows a code and the app
accepts it.

### Mobile push

`send-mobile-push` delivers new inbox notifications to phones running the
mobile app (`mobile/`). It needs migration `20261220090000_mobile_push_tokens`
and the cron job above. No extra secret is required; set `EXPO_ACCESS_TOKEN`
on the function only if "Enhanced push security" is turned on for the Expo
project (`npx supabase secrets set EXPO_ACCESS_TOKEN=...`).

Check it: sign in on a phone build, turn on **More → Inbox push**, have someone
assign you a task, and within a minute the phone shows it. The function's JSON
response (`claimed`, `sent`, `removedTokens`) is in the function logs.

## 5. Auth redirect

Supabase → Authentication → URL Configuration: add `https://<DOMAIN>/auth/callback` to Redirect URLs, and set Site URL to `https://<DOMAIN>`.

## 6. Smoke test (two browser profiles, two accounts)

1. Account A signs up, creates a workspace and invites B by email.
2. B accepts, then sees the workspace in the switcher.
3. A changes B's role to viewer. B can no longer add tasks.
4. A quick-adds a task on Home. It appears under Today.
5. A assigns a task to B. It appears on B's Home without refresh.
6. B starts and completes a focus session. A's Team page shows the activity.
7. Create a recurring rule. Within an hour, a task is created.

### Mobile alarms: store forms

The app rings real alarms, and Google asks why. In Play Console, under App
content, declare:

- **Exact alarms** (`USE_EXACT_ALARM`): the app has user-set alarms and timers as
  a core feature. Say so in the store listing too.
- **Full-screen intent** (`USE_FULL_SCREEN_INTENT`): core function is an alarm.
- **Foreground service, system exempted**: plays the alarm the user set until
  they stop it. Google may ask for a short video of an alarm ringing.
- **Foreground service, media playback**: keeps the background sound the user
  picked going during a focus session with the screen locked.

Apple needs no form. The permission text is `NSAlarmKitUsageDescription` in
`mobile/app.json`.
