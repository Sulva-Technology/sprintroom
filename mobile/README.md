# SprintRoom Mobile

The native iOS and Android app for SprintRoom, built with Expo (SDK 58) and
Expo Router. It talks straight to the **same Supabase project** as the web app,
so accounts, workspaces, tasks and focus sessions are shared live between the two.
Supabase row-level security is what authorises every read and write, exactly as
on the web.

The app stands on its own: a person can sign up, set up a workspace, invite a
team, do the work and delete their account without opening the website. It needs
the Supabase project, never the Next.js server.

It also works with **no connection at all**. Every screen reads from a copy on
the phone; changes are saved there first and uploaded when there is signal.
Alarms and timers belong to the phone and never need a connection.

## What's in v1

| Tab | What it does |
| --- | --- |
| **My Day** | Your tasks split into Overdue / Today / Up next (same rules as the web Home), plus All open and Blocked views, a project filter, and one-line quick add. |
| **Focus** | Start a 15/25/45/60-minute session on a task or as instant focus; pause, resume, log distractions, and log progress at the end. A nudge comes one minute before the end and an alarm rings at the end, even when the phone is locked. The same tab holds **Alarms** (one-time or repeating, snooze, or for a task) and **Timers** (several at once). |
| **Inbox** | Assignments, comments and blockers, live, with an unread badge on the tab. Tapping one opens the task. Optional push to the phone. |
| **Projects** | Every project with open/done counts; create, edit and delete; tasks by status. |
| **More** | The tour, Friends, Team pulse, Cycle, Rhythms, Finances, Members, Invites, your account, workspace switching, inbox push, sign out. |

Opened from More:

- **How to use SprintRoom**: a seven-step tour with a button to try each part. It
  opens by itself the first time someone reaches My Day, and remembers where they
  stopped. Words and steps are in `src/core/tour.ts`.
- **Team pulse**: who is focusing now, blockers, overdue, tasks gone quiet for 24h, recent activity.
- **Cycle**: start a 1 or 2-week cycle, progress, past cycles.
- **Friends**: pair up with a one-time code and see only the habits a friend
  chose to share. Cheer, nudge and promises work offline and go out later. A
  friend's words show as a phone notification after a sync, with or without push
  set up. Needs `20261228090000_friends.sql`; until that has run, everything else
  still syncs.
- **Rhythms**: weekly habits, ticked on My Day, with streaks and a four-week
  chain. Reminders ring as real alarms, with the app closed. Renaming a habit
  keeps its history.
- **Finances**: income, expenses, adjustments and the balance.
- **Members**: invite (the phone's share sheet tells them), roles, remove, leave, rename or delete the workspace.
- **Your account**: name, password, permanent account deletion.

Task screen: edit title and notes; change status, priority, owner and deadline;
mark blocked with a reason; start a focus session on it; put it in the current
cycle; subtasks, checklist and comments; delete.

Still web-only: labels, dependencies, custom fields, time entries, recurring
tasks, scheduled focus, bulk actions, AI suggestions and avatar upload.

Needs a connection: signing up or in, password changes, invites, member roles,
creating or deleting a workspace, and deleting the account.

Viewers (read-only role) see everything but get no write controls, matching RLS.

## Run it

```bash
cd mobile
npm install
cp .env.example .env.local   # then fill in the values
npx expo start
```

If adding a new package with npm 10 fails with `Cannot read properties of null
(reading 'edgesOut')`, that's an npm 10 bug: run `npx npm@11 install <package>`
instead. Plain `npm install` / `npm ci` from the lockfile work on npm 10.

`.env.local` takes the same Supabase URL and anon key as the web app's
`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
`EXPO_PUBLIC_PRIVACY_URL` is optional while developing.

Scan the QR code with **Expo Go** to try most of the app instantly. Expo Go does
not contain the alarm module, so alarms there are ordinary notifications, and
remote push does not work in it on Android. Use a development build for both:

```bash
npx eas-cli@latest build --profile development --platform ios   # or android
```

## Checks

```bash
npm run check   # tsc --noEmit, expo lint, vitest run
```

The Vitest suite covers the pure logic in `src/core/` (workspace picking, My
Day grouping, deadlines, focus timer and alarm maths, team pulse numbers, member
rules, cycles, rhythms, finances, email codes, alarms and timers), the sync
engine in `src/offline/`, and the offline writes in `src/api/`.

On every push that touches `mobile/`, `.github/workflows/mobile-ios.yml` builds the
real iPhone app and `mobile.yml` the Android one, then rings alarms on an emulator:
asleep in Doze, snoozed, and after a restart with the phone still locked
(`scripts/alarm-restart-test.sh`). It also checks that focus sound plays in the
background and gives way to the alarm (`scripts/focus-sound-test.sh`), and
photographs the main screens in light and dark (`scripts/screenshots.sh`).

## Ship to the stores

1. `npx eas-cli@latest init`: links an Expo project and writes its
   `projectId` into `app.json`. Push notifications need this id.
2. Set the `EXPO_PUBLIC_*` values as EAS environment variables
   (`npx eas-cli@latest env:create`) for the `preview` and `production` environments.
3. `npx eas-cli@latest build --profile production --platform all`
   Both stores require a privacy policy page: put its address in
   `EXPO_PUBLIC_PRIVACY_URL` and in each store listing.
4. `npx eas-cli@latest submit --platform ios` and `--platform android`.

Alarms add two things to the store forms; see "Mobile alarms: store forms" in
[`docs/DEPLOY.md`](../docs/DEPLOY.md).

Bundle id / package: `com.sulvatech.sprintroom` (change in `app.json` before the
first store submission if you want a different one; it can't change afterwards).

## Backend setup

Do these once on the Supabase project; steps are in
[`docs/DEPLOY.md`](../docs/DEPLOY.md):

- Email templates that include the code ("Mobile sign-up and password reset").
  **Without this, new people can't confirm their account in the app.**
- Migration `20261224090000_account_deletion.sql`, which account and workspace
  deletion depend on.

## Push notifications (server side)

Inbox push needs the backend pieces in this repo deployed once:

- migration `supabase/migrations/20261220090000_mobile_push_tokens.sql`
- edge function `supabase/functions/send-mobile-push`, run every minute by cron

Steps are in [`docs/DEPLOY.md`](../docs/DEPLOY.md) (section "Mobile push").
Alarms, timers and reminders need none of this: they are set on the phone itself.

## Alarms

`modules/sprint-alarm` is a small native module; `src/lib/alarms.ts` is the only
code that should call it.

| Phone | How it rings |
| --- | --- |
| Android 8+ | `AlarmManager.setAlarmClock`, then a foreground service that loops the sound on the alarm channel over a full-screen page. Set again after a restart, before the first unlock, and when the clock or time zone changes. |
| iPhone, iOS 26+ | Apple's AlarmKit: sounds through silent mode and Focus, with Stop and Snooze on the lock screen. |
| iPhone before iOS 26 | Repeated time-sensitive notifications. iOS gives apps nothing stronger, so silent mode mutes them. The app says so on the Alarms screen. |

Some Android makers stop background apps unless the user allows them. Alarm-clock
alarms are the kind least affected, but test on the phones your users have.

## Offline

`src/offline/` keeps the rows the user can read in SQLite, one database per user,
with a queue of unsent changes on top.

- Sync uploads the queue in order, then downloads. It runs on launch, when the
  app returns to the front, when signal returns, on live changes, and now and
  then in the background.
- Ids are made on the phone, so an upload whose reply was lost can be sent again
  without making a duplicate.
- A change the server refuses is taken back and listed on the **Sync** screen
  with the reason; the user can try again or discard it.
- If two people edit the same field, the last upload wins.
- Signing out deletes the phone's copy, after a warning if anything is unsent.

## How the code is laid out

```
src/app/            screens (Expo Router: every file is a route)
  (tabs)/           My Day, Projects, Focus, Inbox, More (settings.tsx)
  task/ project/ rhythm/ workspace/   detail and edit screens
  cycle, rhythms, finances, team, invites, account
  sign-in, sign-up, verify, reset-password
src/api/            reads/writes on the phone's copy, one file per area
src/offline/        the phone's copy, the queue of unsent changes, sync
src/core/           pure logic shared in spirit with the web app, unit tested
src/providers/      auth session, active workspace, running focus session
src/lib/            Supabase client, theme, data hook, alarms, notifications
modules/            sprint-alarm, the native alarm module
```

### Rules that keep the phone and the web in agreement

- **Writes mirror the web server actions** in `app/actions/*` (same columns, same
  `task_activity` rows, same "ask for the row back" check because RLS turns a
  forbidden update into zero rows, not an error). If you change one, change both.
- **`src/core/` mirrors pure web helpers** (`lib/tasks/my-day.ts`,
  `lib/tasks/default-project.ts`, `lib/tasks/deadline.ts`,
  `hooks/use-focus-timer.ts`, the Team page maths). Each file names its source.
- **Active workspace** uses the same rule as `pickActiveWorkspaceId`: the stored
  choice if still a member, else the oldest membership.
- **Schema truth is `supabase/migrations/*`**, never `supabase/schema.sql`.
  `tasks` has no `user_id`; `workspace_id` is set by a trigger.
