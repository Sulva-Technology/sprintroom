/** Cycles, mirroring app/actions/cycles.ts and the web Cycle page. */
import { cycleName, newCycleDates, type Cycle } from '@/core/cycles';
import { currentCycle } from '@/core/tasks';
import { supabase } from '@/lib/supabase';

import { listTasksWhere, type Result, type TaskWithProject } from './tasks';

const fail = (error: string): Result<never> => ({ ok: false, error });

export type CycleData = { current: Cycle | null; past: Cycle[]; tasks: TaskWithProject[] };

export async function getCurrentCycle(workspaceId: string, todayKey: string): Promise<Result<Cycle | null>> {
  const { data, error } = await supabase
    .from('cycles')
    .select('id, name, starts_on, ends_on, completed_at, completed_count, carried_over_count')
    .eq('workspace_id', workspaceId)
    .is('completed_at', null);
  if (error) return fail(error.message);
  return { ok: true, data: currentCycle((data ?? []) as Cycle[], todayKey) ?? null };
}

export async function loadCycles(workspaceId: string, todayKey: string): Promise<Result<CycleData>> {
  const [current, pastRes] = await Promise.all([
    getCurrentCycle(workspaceId, todayKey),
    supabase
      .from('cycles')
      .select('id, name, starts_on, ends_on, completed_at, completed_count, carried_over_count')
      .eq('workspace_id', workspaceId)
      .not('completed_at', 'is', null)
      .order('starts_on', { ascending: false })
      .limit(12),
  ]);
  if (!current.ok) return current;
  if (pastRes.error) return fail(pastRes.error.message);
  const past = (pastRes.data ?? []) as Cycle[];
  if (!current.data) return { ok: true, data: { current: null, past, tasks: [] } };
  const tasks = await listTasksWhere('cycle_id', current.data.id);
  return tasks.ok ? { ok: true, data: { current: current.data, past, tasks: tasks.data } } : tasks;
}

export async function startCycle(workspaceId: string, weeks: 1 | 2, todayKey: string, userId: string): Promise<Result> {
  const running = await getCurrentCycle(workspaceId, todayKey);
  if (!running.ok) return running;
  if (running.data) return fail('A cycle is already running');
  const dates = newCycleDates(todayKey, weeks);
  const { error } = await supabase
    .from('cycles')
    .insert({ workspace_id: workspaceId, name: cycleName(dates.starts_on), ...dates, created_by: userId });
  if (error) return fail(error.code === '23505' ? 'A cycle already starts today' : error.message);
  return { ok: true, data: undefined };
}
