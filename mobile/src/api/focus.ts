/**
 * Focus sessions. Mirrors app/actions/focus.ts so a session started on the
 * phone is the same row the web focus tube shows, and vice versa.
 *
 * - One active session per user (a partial unique index enforces it).
 * - completed_pomodoros is incremented by the DB trigger
 *   process_focus_session_completion: never increment it here.
 * - Every lifecycle change writes a task_activity row, like the web.
 */
import { pausedSecondsToBank } from '@/core/focus';
import { canEdit, type WorkspaceRole } from '@/core/workspace';
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

export type FocusSession = {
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
  task_title: string;
  project_name: string;
};

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = (error: string): Result<never> => ({ ok: false, error });

const STALE_AFTER_MS = 3 * 60 * 60 * 1000;

function normalize(row: Record<string, unknown>): FocusSession {
  const task = row.tasks as { title?: string; project_id?: string; projects?: { name?: string } | null } | null;
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    task_id: (row.task_id as string | null) ?? null,
    project_id: (row.project_id as string | null) ?? task?.project_id ?? null,
    workspace_id: (row.workspace_id as string | null) ?? null,
    status: row.status as string,
    duration_minutes: (row.duration_minutes as number) || 25,
    started_at: row.started_at as string,
    paused_at: (row.paused_at as string | null) ?? null,
    total_paused_seconds: (row.total_paused_seconds as number | null) ?? 0,
    distractions_count: (row.distractions_count as number | null) ?? 0,
    task_title: task?.title || 'Instant Focus',
    project_name: task?.projects?.name || 'No Project',
  };
}

/** The user's running session, after abandoning any left running for 3h+ (same rule as the web). */
export async function getActiveFocusSession(userId: string): Promise<Result<FocusSession | null>> {
  const staleThreshold = new Date(Date.now() - STALE_AFTER_MS).toISOString();
  await supabase
    .from('focus_sessions')
    .update({ status: 'abandoned', ended_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'active')
    .lte('started_at', staleThreshold);

  const { data, error } = await supabase
    .from('focus_sessions')
    .select('*, tasks(title, project_id, projects(name))')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return fail(error.message);
  return ok(data ? normalize(data) : null);
}

/**
 * Start a session, optionally on a task. Like the web's
 * createInstantFocusSession, it files the session under the ACTIVE workspace
 * (or the task's own workspace) and refuses viewers up front.
 */
export async function startFocusSession(opts: {
  userId: string;
  workspaceId: string;
  role: WorkspaceRole | undefined;
  durationMinutes: number;
  taskId?: string | null;
}): Promise<Result<FocusSession>> {
  if (!canEdit(opts.role)) return fail('Viewers cannot start focus sessions in this workspace.');

  const existing = await getActiveFocusSession(opts.userId);
  if (existing.ok && existing.data) return ok(existing.data);

  let workspaceId = opts.workspaceId;
  let projectId: string | null = null;
  if (opts.taskId) {
    const { data: task } = await supabase.from('tasks').select('workspace_id, project_id').eq('id', opts.taskId).maybeSingle();
    if (task) {
      workspaceId = (task.workspace_id as string) ?? workspaceId;
      projectId = (task.project_id as string) ?? null;
    }
  }

  const { data, error } = await supabase
    .from('focus_sessions')
    .insert({
      user_id: opts.userId,
      workspace_id: workspaceId,
      task_id: opts.taskId ?? null,
      project_id: projectId,
      status: 'active',
      duration_minutes: opts.durationMinutes,
    })
    .select('*, tasks(title, project_id, projects(name))')
    .single();
  if (error) {
    return fail(error.code === '42501' ? 'You do not have permission to start a focus session in this workspace.' : error.message);
  }

  if (opts.taskId) {
    await supabase.from('task_activity').insert({
      task_id: opts.taskId,
      user_id: opts.userId,
      workspace_id: workspaceId,
      project_id: projectId,
      type: 'focus_session_started',
      body: 'Started a focus session',
    });
  }
  return ok(normalize(data));
}

export async function pauseFocusSession(session: FocusSession): Promise<Result<string>> {
  if (session.status !== 'active' || session.paused_at) return fail('Session is not running');
  const pausedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from('focus_sessions')
    .update({ paused_at: pausedAt })
    .eq('id', session.id)
    .eq('user_id', session.user_id)
    .select('id');
  if (error) return fail(error.message);
  if (!data || data.length === 0) return fail('Focus session not found');
  return ok(pausedAt);
}

export async function resumeFocusSession(session: FocusSession): Promise<Result<number>> {
  // Re-read so a pause started on another device is banked correctly.
  const { data: row } = await supabase
    .from('focus_sessions')
    .select('paused_at, total_paused_seconds')
    .eq('id', session.id)
    .eq('user_id', session.user_id)
    .maybeSingle();
  if (!row?.paused_at) return fail('Session is not paused');
  const total = ((row.total_paused_seconds as number | null) ?? 0) + pausedSecondsToBank(row.paused_at as string, Date.now());
  const { error } = await supabase
    .from('focus_sessions')
    .update({ paused_at: null, total_paused_seconds: total })
    .eq('id', session.id)
    .eq('user_id', session.user_id);
  if (error) return fail(error.message);
  return ok(total);
}

export async function incrementDistraction(session: FocusSession): Promise<Result<number>> {
  const { data: row } = await supabase
    .from('focus_sessions')
    .select('distractions_count')
    .eq('id', session.id)
    .eq('user_id', session.user_id)
    .maybeSingle();
  if (!row) return fail('Focus session not found');
  const next = ((row.distractions_count as number | null) ?? 0) + 1;
  const { error } = await supabase
    .from('focus_sessions')
    .update({ distractions_count: next })
    .eq('id', session.id)
    .eq('user_id', session.user_id);
  if (error) return fail(error.message);
  return ok(next);
}

/** Idempotent, like completeFocusSessionCore: a second call is a no-op. */
export async function completeFocusSession(
  session: FocusSession,
  progressNote: string,
  isMeaningful: boolean,
): Promise<Result> {
  const { data: row } = await supabase
    .from('focus_sessions')
    .select('status, distractions_count, tasks(status)')
    .eq('id', session.id)
    .maybeSingle();
  if (!row) return fail('Session not found');
  if (row.status === 'completed') return ok(undefined);

  const { error } = await supabase
    .from('focus_sessions')
    .update({
      status: 'completed',
      ended_at: new Date().toISOString(),
      progress_note: progressNote,
      is_meaningful: isMeaningful,
      distractions_count: row.distractions_count ?? 0,
    })
    .eq('id', session.id)
    .eq('user_id', session.user_id);
  if (error) return fail(error.message);

  const taskStatus = (row.tasks as unknown as { status?: string } | null)?.status;
  if (session.task_id && (taskStatus === 'backlog' || taskStatus === 'today')) {
    await supabase.from('tasks').update({ status: 'doing' }).eq('id', session.task_id);
  }

  if (session.task_id) {
    await supabase.from('task_activity').insert({
      task_id: session.task_id,
      user_id: session.user_id,
      workspace_id: session.workspace_id,
      project_id: session.project_id,
      type: 'focus_session_completed',
      body: `Completed a focus session. ${progressNote ? 'Note: ' + progressNote : ''}`,
    });
  }
  return ok(undefined);
}

/** Idempotent, like cancelFocusSessionCore. */
export async function cancelFocusSession(session: FocusSession): Promise<Result> {
  const { data: row } = await supabase.from('focus_sessions').select('status').eq('id', session.id).maybeSingle();
  if (!row) return fail('Session not found');
  if (row.status !== 'active') return ok(undefined);

  const { error } = await supabase
    .from('focus_sessions')
    .update({ status: 'cancelled', ended_at: new Date().toISOString() })
    .eq('id', session.id)
    .eq('user_id', session.user_id);
  if (error) return fail(error.message);

  if (session.task_id) {
    await supabase.from('task_activity').insert({
      task_id: session.task_id,
      user_id: session.user_id,
      workspace_id: session.workspace_id,
      project_id: session.project_id,
      type: 'focus_session_cancelled',
      body: 'Cancelled focus session',
    });
  }
  return ok(undefined);
}
