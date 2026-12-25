/**
 * Task rules shared with the web app. Each block names the web file it mirrors;
 * keep them in step when the web rule changes.
 *
 * Live schema reminders (supabase/migrations, NOT supabase/schema.sql):
 *  - no `tasks.user_id`: authorship is `created_by`, assignee is `owner_id`;
 *  - `status` and `priority` are text; `project_id` is NOT NULL;
 *  - `workspace_id` is filled by the set_task_workspace_id trigger: never send it.
 */

// lib/tasks/updatable-fields.ts
export const TASK_STATUSES = ['backlog', 'today', 'doing', 'blocked', 'review', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  today: 'Today',
  doing: 'Doing',
  blocked: 'Blocked',
  review: 'Review',
  done: 'Done',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === 'string' && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string | null;
  deadline: string | null;
  project_id: string;
  workspace_id: string | null;
  owner_id: string | null;
  created_by: string | null;
  blocked_reason: string | null;
  estimate_pomodoros: number | null;
  completed_pomodoros: number | null;
  updated_at: string | null;
  created_at: string | null;
  cycle_id: string | null;
  parent_id: string | null;
};

// lib/tasks/default-project.ts
/**
 * Where a quick-added task goes: the workspace's "General" project (every
 * workspace gets one from createWorkspace), else the oldest project.
 */
export function pickDefaultProjectId(
  projects: { id: string; name: string; created_at: string }[],
): string | undefined {
  const general = projects.find((p) => p.name.trim().toLowerCase() === 'general');
  if (general) return general.id;
  return [...projects].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.id;
}

// lib/tasks/deadline.ts
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Convert a `YYYY-MM-DD` value into the value stored in `tasks.deadline`.
 * Date-only values are pinned to 12:00 UTC: midnight UTC rendered a day early
 * for everyone west of UTC.
 */
export function toDeadlineIso(value: string): string | null {
  if (!value) return null;
  if (DATE_ONLY.test(value)) {
    // Reject impossible dates like 2026-02-31, which Date would roll forward.
    const parsed = new Date(`${value}T12:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new Error('Invalid date');
    }
    return `${value}T12:00:00.000Z`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error('Invalid date');
  return parsed.toISOString();
}

// lib/tasks/my-day.ts
export type MyDayGroups<T> = { overdue: T[]; today: T[]; upNext: T[] };

type MyDayTask = Pick<Task, 'status' | 'priority' | 'deadline' | 'owner_id' | 'created_by'>;

const ACTIVE_STATUSES = new Set(['today', 'doing', 'blocked', 'review']);
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

const rank = (t: MyDayTask) => PRIORITY_RANK[t.priority ?? 'medium'] ?? 2;
const dueKey = (t: MyDayTask) => (t.deadline ? t.deadline.slice(0, 10) : null);

/** Mine = assigned to me, or created by me and still unassigned. */
export function isMyTask(task: Pick<Task, 'owner_id' | 'created_by'>, userId: string): boolean {
  return task.owner_id === userId || (task.owner_id === null && task.created_by === userId);
}

/**
 * Split my open tasks into Overdue / Today / Up next. Deadlines are compared as
 * calendar dates against `todayKey` in the user's own timezone.
 */
export function groupMyDay<T extends MyDayTask>(tasks: T[], userId: string, todayKey: string): MyDayGroups<T> {
  const groups: MyDayGroups<T> = { overdue: [], today: [], upNext: [] };

  for (const t of tasks) {
    if (t.status === 'done' || !isMyTask(t, userId)) continue;
    const due = dueKey(t);
    if (due && due < todayKey) groups.overdue.push(t);
    else if (ACTIVE_STATUSES.has(t.status) || due === todayKey) groups.today.push(t);
    else groups.upNext.push(t);
  }

  groups.overdue.sort((a, b) => (dueKey(a) ?? '').localeCompare(dueKey(b) ?? ''));
  groups.today.sort((a, b) => {
    const doing = Number(b.status === 'doing') - Number(a.status === 'doing');
    return doing !== 0 ? doing : rank(a) - rank(b);
  });
  groups.upNext.sort((a, b) => {
    const da = dueKey(a);
    const db = dueKey(b);
    if (da && db && da !== db) return da.localeCompare(db);
    if (da && !db) return -1;
    if (!da && db) return 1;
    return rank(a) - rank(b);
  });

  return groups;
}

/** Calendar date (`YYYY-MM-DD`) of `now` in `timeZone`; unknown zones fall back to UTC. */
export function dateKeyInTimeZone(now: Date, timeZone: string | null | undefined): string {
  const format = (tz: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  try {
    return format(timeZone || 'UTC');
  } catch {
    return format('UTC');
  }
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

// lib/cycles/cycle.ts
export function currentCycle<T extends { starts_on: string; ends_on: string; completed_at: string | null }>(
  cycles: T[],
  todayKey: string,
): T | undefined {
  return cycles.find((c) => !c.completed_at && c.starts_on <= todayKey && todayKey <= c.ends_on);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-22" as "Dec 22", with the year only when it isn't this one. */
export function shortDate(dateKey: string, todayKey: string): string {
  const [year, month, day] = dateKey.slice(0, 10).split('-');
  return `${MONTHS[Number(month) - 1]} ${Number(day)}${year === todayKey.slice(0, 4) ? '' : `, ${year}`}`;
}

/** Human label for a stored deadline, relative to today. */
export function describeDeadline(deadline: string | null, todayKey: string): string | null {
  if (!deadline) return null;
  const due = deadline.slice(0, 10);
  if (due === todayKey) return 'Due today';
  const dayMs = 24 * 60 * 60 * 1000;
  const diff = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / dayMs);
  if (diff === 1) return 'Due tomorrow';
  if (diff === -1) return 'Due yesterday';
  if (diff < 0) return `${-diff} days overdue`;
  if (diff < 7) return `Due in ${diff} days`;
  return `Due ${shortDate(due, todayKey)}`;
}
