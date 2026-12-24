/**
 * Focus sessions, on the phone's own copy, with the rules of app/actions/focus.ts:
 *
 * - One active session per user (a partial unique index enforces it; see
 *   settleDuplicate in src/offline/sync.ts for when the web has one too).
 * - completed_pomodoros is incremented by the DB trigger
 *   process_focus_session_completion: never send it.
 * - Every lifecycle change writes a task_activity row, like the web.
 */
import { KEEP_GOING_MINUTES, overrunSeconds, pausedSecondsToBank } from '@/core/focus';
import type { Task } from '@/core/tasks';
import { local, newId } from '@/offline';

import { done, fail, mayEdit, newestFirst, ok, type Result } from './result';
import { logActivity } from './tasks';

type SessionRow = {
  id: string;
  user_id: string;
  task_id: string | null;
  project_id: string | null;
  workspace_id: string | null;
  status: string;
  duration_minutes: number;
  started_at: string;
  paused_at: string | null;
  total_paused_seconds: number | null;
  distractions_count: number | null;
};
export type FocusSession = SessionRow & { task_title: string; project_name: string };

const STALE_AFTER_MS = 3 * 60 * 60 * 1000;
const LABEL = 'Focus session';
const NOT_FOUND = 'Focus session not found';

function describe(row: SessionRow): FocusSession {
  const task = local().get<Task>('tasks', row.task_id);
  const project = local().get<{ name: string }>('projects', row.project_id ?? task?.project_id);
  return {
    ...row,
    duration_minutes: row.duration_minutes || 25,
    paused_at: row.paused_at ?? null,
    total_paused_seconds: row.total_paused_seconds ?? 0,
    distractions_count: row.distractions_count ?? 0,
    task_title: task?.title || 'Instant Focus',
    project_name: project?.name || 'No Project',
  };
}

const current = (s: FocusSession) => local().get<SessionRow>('focus_sessions', s.id);

/** The user's running session, after abandoning any left running for 3h+ (same rule as the web). */
export async function getActiveFocusSession(userId: string): Promise<Result<FocusSession | null>> {
  const active = newestFirst(local().where<SessionRow>('focus_sessions', { user_id: userId, status: 'active' }), 'started_at');
  const stale = active.filter((s) => Date.now() - Date.parse(s.started_at) >= STALE_AFTER_MS);
  for (const s of stale) {
    local().update('focus_sessions', s.id, { status: 'abandoned', ended_at: new Date().toISOString() }, LABEL);
  }
  const running = active.find((s) => !stale.includes(s));
  return ok(running ? describe(running) : null);
}

/** Start a session, optionally on a task, filed under the task's workspace or the active one. */
export async function startFocusSession(opts: {
  userId: string;
  workspaceId: string;
  durationMinutes: number;
  taskId?: string | null;
}): Promise<Result<FocusSession>> {
  const existing = await getActiveFocusSession(opts.userId);
  if (existing.ok && existing.data) return ok(existing.data);

  const task = local().get<Task>('tasks', opts.taskId);
  const workspaceId = task?.workspace_id ?? opts.workspaceId;
  if (!mayEdit(workspaceId)) return fail('Viewers cannot start focus sessions in this workspace.');
  const now = new Date().toISOString();
  const row = {
    id: newId(),
    user_id: opts.userId,
    workspace_id: workspaceId,
    task_id: task?.id ?? null,
    project_id: task?.project_id ?? null,
    status: 'active',
    duration_minutes: opts.durationMinutes,
    // Sent, not left to the server: it may only hear about this hours later.
    started_at: now,
    created_at: now,
    paused_at: null,
    total_paused_seconds: 0,
    distractions_count: 0,
  };
  local().insert('focus_sessions', row, LABEL);
  log(row, 'focus_session_started', 'Started a focus session');
  return ok(describe(row));
}

function log(s: Pick<SessionRow, 'task_id' | 'workspace_id' | 'project_id'>, type: string, body: string) {
  if (s.task_id) logActivity({ task_id: s.task_id, workspace_id: s.workspace_id, project_id: s.project_id, type, body });
}

export async function pauseFocusSession(session: FocusSession): Promise<Result<string>> {
  const row = current(session);
  if (!row) return fail(NOT_FOUND);
  if (row.status !== 'active' || row.paused_at) return fail('Session is not running');
  const pausedAt = new Date().toISOString();
  local().update('focus_sessions', row.id, { paused_at: pausedAt }, LABEL);
  return ok(pausedAt);
}

export async function resumeFocusSession(session: FocusSession): Promise<Result<number>> {
  const row = current(session);
  if (!row?.paused_at) return fail('Session is not paused');
  const total = (row.total_paused_seconds ?? 0) + pausedSecondsToBank(row.paused_at, Date.now());
  local().update('focus_sessions', row.id, { paused_at: null, total_paused_seconds: total }, LABEL);
  return ok(total);
}

/** "Keep going" after a two-minute start: the same running session, made longer. */
export async function extendFocusSession(session: FocusSession): Promise<Result<FocusSession>> {
  const row = current(session);
  if (!row) return fail(NOT_FOUND);
  if (row.status !== 'active') return fail('This session has already ended.');
  const paused = row.total_paused_seconds ?? 0;
  const over = row.paused_at
    ? 0
    : overrunSeconds({ startedAt: row.started_at, durationMinutes: row.duration_minutes, totalPausedSeconds: paused }, Date.now());
  const change = { duration_minutes: KEEP_GOING_MINUTES, total_paused_seconds: paused + over };
  local().update('focus_sessions', row.id, change, LABEL);
  return ok(describe({ ...row, ...change }));
}

export async function incrementDistraction(session: FocusSession): Promise<Result<number>> {
  const row = current(session);
  if (!row) return fail(NOT_FOUND);
  const next = (row.distractions_count ?? 0) + 1;
  local().update('focus_sessions', row.id, { distractions_count: next }, LABEL);
  return ok(next);
}

/** Idempotent, like completeFocusSessionCore: a second call is a no-op. */
export async function completeFocusSession(session: FocusSession, progressNote: string, isMeaningful: boolean): Promise<Result> {
  const row = current(session);
  if (!row) return fail(NOT_FOUND);
  if (row.status === 'completed') return done;
  local().update(
    'focus_sessions',
    row.id,
    {
      status: 'completed',
      ended_at: new Date().toISOString(),
      progress_note: progressNote,
      is_meaningful: isMeaningful,
      distractions_count: row.distractions_count ?? 0,
    },
    LABEL,
  );
  const task = local().get<Task>('tasks', row.task_id);
  if (task && (task.status === 'backlog' || task.status === 'today')) {
    local().update('tasks', task.id, { status: 'doing' }, `Task "${task.title}"`);
  }
  log(row, 'focus_session_completed', `Completed a focus session. ${progressNote ? 'Note: ' + progressNote : ''}`);
  return done;
}

/** Idempotent, like cancelFocusSessionCore. */
export async function cancelFocusSession(session: FocusSession): Promise<Result> {
  const row = current(session);
  if (!row) return fail(NOT_FOUND);
  if (row.status !== 'active') return done;
  local().update('focus_sessions', row.id, { status: 'cancelled', ended_at: new Date().toISOString() }, LABEL);
  log(row, 'focus_session_cancelled', 'Cancelled focus session');
  return done;
}
