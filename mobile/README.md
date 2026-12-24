# SprintRoom Mobile

The native iOS and Android app for SprintRoom, built with Expo (SDK 58) and
Expo Router. It talks straight to the **same Supabase project** as the web app,
so accounts, workspaces, tasks and focus sessions are shared live between the two.
Supabase row-level security is what authorises every read and write, exactly as
on the web.

The app stands on its own: a person can sign up, set up a workspace, invite a
team, do the work and delete their account without opening the website. It needs
the Supabase project, never the Next.js server.

## What's in v1

| Tab | What it does |
| --- | --- |
| **My Day** | Your tasks split into Overdue / Today / Up next (same rules as the web Home), plus All open and Blocked views, a project filter, and one-line quick add. |
| **Focus** | Start a 15/25/45/60-minute session on a task or as instant focus; pause, resume, log distractions, and log progress at the end. Alarms fire one minute before the end and at the end **even when the phone is locked**. |
| **Inbox** | Assignments, comments and blockers, live, with an unread badge on the tab. Tapping one opens the task. Optional push to the phone. |
| **Projects** | Every project with open/done counts; create, edit and delete; tasks by status. |
| **More** | Team pulse, Cycle, Rhythms, Finances, Members, Invites, your account, workspace switching, inbox push, sign out. |

Opened from More:

- **Team pulse**: who is focusing now, blockers, overdue, tasks gone quiet for 24h, recent activity.
- **Cycle**: start a 1 or 2-week cycle, progress, past cycles.
- **Rhythms**: weekly habits with check-off. Reminders are scheduled on the phone, so they fire with the app closed.
- **Finances**: income, expenses, adjustments and the balance.
- **Members**: invite (the phone's share sheet tells them), roles, remove, leave, rename or delete the workspace.
- **Your account**: name, password, permanent account deletion.

Task screen: edit title and notes; change status, priority, owner and deadline;
mark blocked with a reason; start a focus session on it; put it in the current
cycle; subtasks, checklist and comments; delete.

Still web-only: labels, dependencies, custom fields, time entries, recurring
tasks, scheduled focus, bulk actions, AI suggestions and avatar upload.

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

Scan the QR code with **Expo Go** to try most of the app instantly. Remote push
does not work in Expo Go on Android; use a development build for that:

```bash
npx eas-cli@latest build --profile development --platform ios   # or android
```

## Checks

```bash
npm run check   # tsc --noEmit, expo lint, vitest run
```

The Vitest suite covers the pure logic in `src/core/` (workspace picking, My
Day grouping, deadlines, focus timer and alarm maths, team pulse numbers, member
rules, cycles, rhythms, finances, email codes).

## Ship to the stores

1. `npx eas-cli@latest init`: links an Expo project and writes its
   `projectId` into `app.json`. Push notifications need this id.
2. Set the `EXPO_PUBLIC_*` values as EAS environment variables
   (`npx eas-cli@latest env:create`) for the `preview` and `production` environments.
3. `npx eas-cli@latest build --profile production --platform all`
   Both stores require a privacy policy page: put its address in
   `EXPO_PUBLIC_PRIVACY_URL` and in each store listing.
4. `npx eas-cli@latest submit --platform ios` and `--platform android`.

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
Focus alarms need none of this: they are scheduled on the phone itself.

## How the code is laid out

```
src/app/            screens (Expo Router: every file is a route)
  (tabs)/           My Day, Projects, Focus, Inbox, More (settings.tsx)
  task/ project/ rhythm/ workspace/   detail and edit screens
  cycle, rhythms, finances, team, invites, account
  sign-in, sign-up, verify, reset-password
src/api/            Supabase reads/writes, one file per area
src/core/           pure logic shared in spirit with the web app, unit tested
src/providers/      auth session, active workspace, running focus session
src/lib/            Supabase client, theme, data + realtime hook, notifications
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
