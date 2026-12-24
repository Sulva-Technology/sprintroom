/** Cycles, mirroring app/actions/cycles.ts and the web Cycle page. */
import { cycleName, newCycleDates, type Cycle } from '@/core/cycles';
import { currentCycle } from '@/core/tasks';
import { local, newId } from '@/offline';

import { done, fail, mayEdit, ok, VIEW_ONLY, type Result } from './result';
import { listTasksWhere, type TaskWithProject } from './tasks';

export type CycleData = { current: Cycle | null; past: Cycle[]; tasks: TaskWithProject[] };

const cyclesOf = (workspaceId: string) => local().where<Cycle>('cycles', { workspace_id: workspaceId });

export async function getCurrentCycle(workspaceId: string, todayKey: string): Promise<Result<Cycle | null>> {
  return ok(currentCycle(cyclesOf(workspaceId), todayKey) ?? null);
}

export async function loadCycles(workspaceId: string, todayKey: string): Promise<Result<CycleData>> {
  const current = currentCycle(cyclesOf(workspaceId), todayKey) ?? null;
  const past = cyclesOf(workspaceId)
    .filter((c) => c.completed_at)
    .sort((a, b) => b.starts_on.localeCompare(a.starts_on))
    .slice(0, 12);
  if (!current) return ok({ current, past, tasks: [] });
  const tasks = await listTasksWhere('cycle_id', current.id);
  return tasks.ok ? ok({ current, past, tasks: tasks.data }) : tasks;
}

export async function startCycle(workspaceId: string, weeks: 1 | 2, todayKey: string, userId: string): Promise<Result> {
  if (!mayEdit(workspaceId)) return fail(VIEW_ONLY);
  if (currentCycle(cyclesOf(workspaceId), todayKey)) return fail('A cycle is already running');
  const dates = newCycleDates(todayKey, weeks);
  if (cyclesOf(workspaceId).some((c) => c.starts_on === dates.starts_on)) return fail('A cycle already starts today');
  const name = cycleName(dates.starts_on);
  local().insert('cycles', { id: newId(), workspace_id: workspaceId, name, ...dates, created_by: userId }, name);
  return done;
}
