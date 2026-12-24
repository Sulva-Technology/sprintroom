/** What hangs off a task: comments, checklist, subtasks (app/actions/{task-details,hierarchy}.ts). */
import { local, newId } from '@/offline';

import { done, fail, mayEdit, ok, oldestFirst, VIEW_ONLY, type Result } from './result';

export type TaskComment = { id: string; user_id: string | null; content: string; created_at: string };
export type ChecklistItem = { id: string; title: string; is_completed: boolean; created_at: string };
export type Subtask = { id: string; title: string; status: string; created_at: string };
export type TaskExtras = { comments: TaskComment[]; checklist: ChecklistItem[]; subtasks: Subtask[] };

export async function loadTaskExtras(taskId: string): Promise<Result<TaskExtras>> {
  return ok({
    comments: oldestFirst(local().where<TaskComment>('task_comments', { task_id: taskId }), 'created_at'),
    checklist: oldestFirst(local().where<ChecklistItem>('task_checklist_items', { task_id: taskId }), 'created_at'),
    subtasks: oldestFirst(local().where<Subtask>('tasks', { parent_id: taskId }), 'created_at'),
  });
}

type TaskRef = { id: string; project_id: string; workspace_id: string | null };

const clip = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);
const now = () => new Date().toISOString();

export async function addComment(task: TaskRef, text: string, userId: string): Promise<Result> {
  if (!mayEdit(task.workspace_id)) return fail(VIEW_ONLY);
  const content = text.trim();
  local().insert(
    'task_comments',
    { id: newId(), task_id: task.id, workspace_id: task.workspace_id, project_id: task.project_id, user_id: userId, content, created_at: now() },
    `Comment "${clip(content)}"`,
  );
  return done;
}

export async function deleteComment(id: string): Promise<Result> {
  return local().remove('task_comments', id, 'Deleting a comment') ? done : fail('Comment not found');
}

export async function addChecklistItem(taskId: string, title: string): Promise<Result> {
  local().insert(
    'task_checklist_items',
    { id: newId(), task_id: taskId, title: title.trim(), is_completed: false, created_at: now() },
    `Checklist item "${clip(title.trim())}"`,
  );
  return done;
}

export async function setChecklistItem(id: string, isCompleted: boolean): Promise<Result> {
  const updated = local().update('task_checklist_items', id, { is_completed: isCompleted }, 'Checklist change');
  return updated ? done : fail('This item is no longer here');
}

export async function deleteChecklistItem(id: string): Promise<Result> {
  return local().remove('task_checklist_items', id, 'Checklist change') ? done : fail('This item is no longer here');
}

/** One level deep; the enforce_task_parent trigger is the authority. */
export async function addSubtask(parent: TaskRef, title: string, userId: string): Promise<Result> {
  if (!mayEdit(parent.workspace_id)) return fail(VIEW_ONLY);
  local().insert(
    'tasks',
    {
      id: newId(),
      project_id: parent.project_id,
      parent_id: parent.id,
      title: title.trim(),
      status: 'backlog',
      priority: 'medium',
      created_by: userId,
      created_at: now(),
    },
    `Subtask "${clip(title.trim())}"`,
    { workspace_id: parent.workspace_id },
  );
  return done;
}
