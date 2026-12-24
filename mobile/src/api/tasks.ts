/**
 * Task reads and writes, on the phone's own copy (src/offline). Each write
 * sends the same columns and activity rows as the web server action of the same
 * name (app/actions/tasks.ts); the sync engine delivers it when there is signal.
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
import { local, me, newId, syncNow } from '@/offline';

import { done, fail, mayAdmin, mayEdit, newestFirst, ok, oldestFirst, VIEW_ONLY, type Result } from './result';

export type { Result } from './result';

export type Project = { id: string; name: string; created_at: string };
export type Member = { id: string; name: string; email: string; role: string };

export type TaskWithProject = Task & { project_name: string | null };

const NOT_FOUND = 'This task is no longer here. It may have been deleted.';

const taskLabel = (title: string) => `Task "${title}"`;

function withProject(task: Task): TaskWithProject {
  return { ...task, project_name: local().get<{ name: string }>('projects', task.project_id)?.name ?? null };
}

export function logActivity(row: {
  task_id: string | null;
  project_id: string | null;
  workspace_id: string | null;
  type: string;
  body: string | null;
}) {
  if (!mayEdit(row.workspace_id)) return;
  local().insert('task_activity', { id: newId(), ...row, user_id: me(), created_at: new Date().toISOString() }, 'Activity entry');
}

export async function listWorkspaceTasks(workspaceId: string): Promise<Result<TaskWithProject[]>> {
  return ok(newestFirst(local().where<Task>('tasks', { workspace_id: workspaceId }), 'updated_at').map(withProject));
}

/** Every task of one project or cycle. */
export async function listTasksWhere(column: 'project_id' | 'cycle_id', id: string): Promise<Result<TaskWithProject[]>> {
  return ok(newestFirst(local().where<Task>('tasks', { [column]: id }), 'updated_at').map(withProject));
}

export async function getTask(id: string): Promise<Result<TaskWithProject>> {
  let task = local().get<Task>('tasks', id);
  if (!task) {
    // A push notification can arrive before the task it is about.
    await syncNow();
    task = local().get<Task>('tasks', id);
  }
  return task ? ok(withProject(task)) : fail(NOT_FOUND);
}

export async function listProjects(workspaceId: string): Promise<Result<Project[]>> {
  return ok(oldestFirst(local().where<Project>('projects', { workspace_id: workspaceId }), 'created_at'));
}

type ProfileRow = { id: string; full_name: string | null; email: string | null };

export async function listMembers(workspaceId: string): Promise<Result<Member[]>> {
  return ok(
    local()
      .where<{ user_id: string; role: string }>('workspace_members', { workspace_id: workspaceId })
      .map((m) => {
        const p = local().get<ProfileRow>('profiles', m.user_id);
        return { id: m.user_id, name: p?.full_name || p?.email || 'Teammate', email: p?.email ?? '', role: m.role };
      }),
  );
}

function change(id: string, values: Record<string, unknown>): Result {
  const task = local().get<Task>('tasks', id);
  if (!task) return fail(NOT_FOUND);
  if (!mayEdit(task.workspace_id)) return fail(VIEW_ONLY);
  local().update('tasks', id, values, taskLabel(task.title));
  return done;
}

export async function updateTaskStatus(id: string, status: TaskStatus): Promise<Result> {
  return change(id, { status });
}

export async function markBlocked(id: string, reason: string): Promise<Result> {
  const trimmed = reason.trim();
  if (!trimmed) return fail('Reason is required');
  return change(id, { status: 'blocked', blocked_reason: trimmed });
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
  return change(id, patch);
}

/** Assign or (with null) unassign, and log it to the activity feed like the web. */
export async function assignOwner(id: string, ownerId: string | null): Promise<Result> {
  const res = change(id, { owner_id: ownerId });
  const task = local().get<Task>('tasks', id);
  if (res.ok && task) {
    logActivity({
      task_id: task.id,
      project_id: task.project_id,
      workspace_id: task.workspace_id,
      type: ownerId ? 'assigned' : 'unassigned',
      body: ownerId,
    });
  }
  return res;
}

export async function deleteTask(id: string): Promise<Result> {
  const task = local().get<Task>('tasks', id);
  if (!task) return fail(NOT_FOUND);
  if (!mayAdmin(task.workspace_id) && task.created_by !== me()) {
    return fail('Only workspace admins or the person who created this task can delete it.');
  }
  local().remove('tasks', id, taskLabel(task.title));
  return done;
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
  const project = local().get<{ workspace_id: string }>('projects', input.projectId);
  if (!project) return fail('This project is no longer here. Pick another one.');
  if (!mayEdit(project.workspace_id)) return fail(VIEW_ONLY);

  const id = newId();
  local().insert(
    'tasks',
    {
      id,
      project_id: input.projectId,
      title,
      description: input.description?.trim() || null,
      status: input.status ?? 'backlog',
      owner_id: input.ownerId ?? null,
      priority: input.priority ?? 'medium',
      deadline,
      estimate_pomodoros: 0,
      ...(input.cycleId ? { cycle_id: input.cycleId } : {}),
      // No user_id on tasks: authorship is created_by.
      created_by: userId,
      created_at: new Date().toISOString(),
    },
    taskLabel(title),
    // Set by the set_task_workspace_id trigger, so shown here but never sent.
    { workspace_id: project.workspace_id },
  );
  return ok(id);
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
  if (!title.trim()) return fail('Title is required');
  if (!mayEdit(workspaceId)) return fail(VIEW_ONLY);
  let projectId = pickDefaultProjectId(local().where<Project>('projects', { workspace_id: workspaceId }));
  if (!projectId) {
    projectId = newId();
    local().insert(
      'projects',
      { id: projectId, workspace_id: workspaceId, name: 'General', description: 'Default project for this workspace', created_by: userId },
      'Project "General"',
    );
  }
  const running = currentCycle(
    local().where<{ id: string; starts_on: string; ends_on: string; completed_at: string | null }>('cycles', { workspace_id: workspaceId }),
    dateKeyInTimeZone(new Date(), timezone),
  );
  return createTask({ projectId, title, status: 'today', ownerId: userId, cycleId: running?.id ?? null }, userId);
}
