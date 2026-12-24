/**
 * Task reads and writes. Each write mirrors the web server action of the same
 * name (app/actions/tasks.ts): same columns, same activity rows, and the same
 * "ask for the row back" rule, because RLS turns a forbidden UPDATE/DELETE into
 * zero matched rows rather than an error.
 */
import {
  currentCycle,
  dateKeyInTimeZone,
  pickDefaultProjectId,
  toDeadlineIso,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '@/core/tasks';
import { supabase } from '@/lib/supabase';

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = (error: string): Result<never> => ({ ok: false, error });

const TASK_COLUMNS =
  'id, title, description, status, priority, deadline, project_id, workspace_id, owner_id, created_by, blocked_reason, estimate_pomodoros, completed_pomodoros, updated_at, created_at, cycle_id, parent_id';

export type Project = { id: string; name: string; created_at: string };
export type Member = { id: string; name: string; email: string; role: string };

export type TaskWithProject = Task & { project_name: string | null };

export async function listWorkspaceTasks(workspaceId: string): Promise<Result<TaskWithProject[]>> {
  const { data, error } = await supabase
    .from('tasks')
    .select(`${TASK_COLUMNS}, projects(name)`)
    .eq('workspace_id', workspaceId)
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) return fail(error.message);
  return ok(
    (data ?? []).map((row) => {
      const project = row.projects as unknown as { name: string } | null;
      return { ...(row as unknown as Task), project_name: project?.name ?? null };
    }),
  );
}

/** Every task of one project or cycle. */
export async function listTasksWhere(column: 'project_id' | 'cycle_id', id: string): Promise<Result<TaskWithProject[]>> {
  const { data, error } = await supabase
    .from('tasks')
    .select(`${TASK_COLUMNS}, projects(name)`)
    .eq(column, id)
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) return fail(error.message);
  return ok(
    (data ?? []).map((row) => ({
      ...(row as unknown as Task),
      project_name: (row.projects as unknown as { name: string } | null)?.name ?? null,
    })),
  );
}

export async function getTask(id: string): Promise<Result<TaskWithProject>> {
  const { data, error } = await supabase.from('tasks').select(`${TASK_COLUMNS}, projects(name)`).eq('id', id).maybeSingle();
  if (error) return fail(error.message);
  if (!data) return fail('Task not found');
  const project = data.projects as unknown as { name: string } | null;
  return ok({ ...(data as unknown as Task), project_name: project?.name ?? null });
}

export async function listProjects(workspaceId: string): Promise<Result<Project[]>> {
  const { data, error } = await supabase
    .from('projects')
    .select('id, name, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true });
  if (error) return fail(error.message);
  return ok((data ?? []) as Project[]);
}

export async function listMembers(workspaceId: string): Promise<Result<Member[]>> {
  const { data: rows, error } = await supabase
    .from('workspace_members')
    .select('user_id, role')
    .eq('workspace_id', workspaceId);
  if (error) return fail(error.message);
  const ids = Array.from(new Set((rows ?? []).map((r) => r.user_id as string)));
  if (ids.length === 0) return ok([]);
  const { data: profiles } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  return ok(
    (rows ?? []).map((r) => {
      const p = byId.get(r.user_id as string);
      return {
        id: r.user_id as string,
        name: (p?.full_name as string | null) || (p?.email as string | null) || 'Teammate',
        email: (p?.email as string | null) ?? '',
        role: r.role as string,
      };
    }),
  );
}

export async function updateTaskStatus(id: string, status: TaskStatus): Promise<Result> {
  const { data, error } = await supabase.from('tasks').update({ status }).eq('id', id).select('id');
  if (error) return fail(error.message);
  if (!data || data.length === 0) return fail('Task not found, or you do not have permission to change it');
  return ok(undefined);
}

export async function markBlocked(id: string, reason: string): Promise<Result> {
  const trimmed = reason.trim();
  if (!trimmed) return fail('Reason is required');
  const { data, error } = await supabase
    .from('tasks')
    .update({ status: 'blocked', blocked_reason: trimmed })
    .eq('id', id)
    .select('id');
  if (error) return fail(error.message);
  if (!data || data.length === 0) return fail('Task not found, or you do not have permission to change it');
  return ok(undefined);
}

export async function updateTaskFields(
  id: string,
  fields: { title?: string; description?: string | null; priority?: TaskPriority; deadline?: string | null; cycle_id?: string | null },
): Promise<Result> {
  const patch: Record<string, unknown> = {};
  if (fields.title !== undefined) {
    const title = fields.title.trim();
    if (!title || title.length > 500) return fail('Title must be 1 to 500 characters');
    patch.title = title;
  }
  if (fields.description !== undefined) patch.description = fields.description?.trim() || null;
  if (fields.priority !== undefined) patch.priority = fields.priority;
  if (fields.cycle_id !== undefined) patch.cycle_id = fields.cycle_id;
  if (fields.deadline !== undefined) {
    try {
      patch.deadline = fields.deadline ? toDeadlineIso(fields.deadline) : null;
    } catch {
      return fail('Invalid deadline');
    }
  }
  const { data, error } = await supabase.from('tasks').update(patch).eq('id', id).select('id');
  if (error) return fail(error.message);
  if (!data || data.length === 0) return fail('Task not found, or you do not have permission to change it');
  return ok(undefined);
}

/** Assign or (with null) unassign, and log it to the activity feed like the web. */
export async function assignOwner(id: string, ownerId: string | null, actorId: string): Promise<Result> {
  const { data: task, error } = await supabase
    .from('tasks')
    .update({ owner_id: ownerId })
    .eq('id', id)
    .select('id, project_id, workspace_id')
    .maybeSingle();
  if (error) return fail(error.message);
  if (!task) return fail('You do not have permission to assign this task');

  // Best effort: the assignment already succeeded.
  await supabase.from('task_activity').insert({
    task_id: task.id,
    project_id: task.project_id,
    workspace_id: task.workspace_id,
    user_id: actorId,
    type: ownerId ? 'assigned' : 'unassigned',
    body: ownerId,
  });
  return ok(undefined);
}

export async function deleteTask(id: string): Promise<Result> {
  const { data, error } = await supabase.from('tasks').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  if (!data || data.length === 0) return fail('Task not found, or you do not have permission to delete it');
  return ok(undefined);
}

export type NewTask = {
  projectId: string;
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  ownerId?: string | null;
  deadline?: string;
  cycleId?: string | null;
};

export async function createTask(input: NewTask, userId: string): Promise<Result<string>> {
  const title = input.title.trim();
  if (!title) return fail('Title is required');
  if (title.length > 200) return fail('Title must be 200 characters or fewer');
  let deadline: string | null = null;
  try {
    deadline = input.deadline ? toDeadlineIso(input.deadline) : null;
  } catch {
    return fail('Invalid deadline');
  }

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      project_id: input.projectId,
      title,
      description: input.description?.trim() || null,
      status: input.status ?? 'backlog',
      owner_id: input.ownerId ?? null,
      priority: input.priority ?? 'medium',
      deadline,
      estimate_pomodoros: 0,
      ...(input.cycleId ? { cycle_id: input.cycleId } : {}),
      // No user_id on tasks: authorship is created_by. workspace_id comes from
      // the set_task_workspace_id trigger.
      created_by: userId,
    })
    .select('id')
    .single();
  if (error) return fail(error.message);
  return ok(data.id as string);
}

/**
 * Mirror of quickAddTask: goes to the workspace's General project (created if
 * the workspace has none), assigned to me, status 'today', in the running cycle.
 */
export async function quickAddTask(
  title: string,
  workspaceId: string,
  userId: string,
  timezone: string | null,
): Promise<Result<string>> {
  const { data: projects, error: projectsError } = await supabase
    .from('projects')
    .select('id, name, created_at')
    .eq('workspace_id', workspaceId);
  if (projectsError) return fail(projectsError.message);

  let projectId = pickDefaultProjectId((projects ?? []) as Project[]);
  if (!projectId) {
    const { data: created, error } = await supabase
      .from('projects')
      .insert({ workspace_id: workspaceId, name: 'General', description: 'Default project for this workspace', created_by: userId })
      .select('id')
      .single();
    if (error || !created) return fail(error?.message ?? 'Could not create a default project');
    projectId = created.id as string;
  }

  const { data: openCycles } = await supabase
    .from('cycles')
    .select('id, starts_on, ends_on, completed_at')
    .eq('workspace_id', workspaceId)
    .is('completed_at', null);
  const running = currentCycle(
    (openCycles ?? []) as { id: string; starts_on: string; ends_on: string; completed_at: string | null }[],
    dateKeyInTimeZone(new Date(), timezone),
  );

  return createTask({ projectId, title, status: 'today', ownerId: userId, cycleId: running?.id ?? null }, userId);
}
