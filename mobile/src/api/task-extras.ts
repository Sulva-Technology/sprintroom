/** What hangs off a task: comments, checklist, subtasks (app/actions/{task-details,hierarchy}.ts). */
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

const done: Result = { ok: true, data: undefined };
const fail = (error: string): Result<never> => ({ ok: false, error });

export type TaskComment = { id: string; user_id: string | null; content: string; created_at: string };
export type ChecklistItem = { id: string; title: string; is_completed: boolean };
export type Subtask = { id: string; title: string; status: string };
export type TaskExtras = { comments: TaskComment[]; checklist: ChecklistItem[]; subtasks: Subtask[] };

export async function loadTaskExtras(taskId: string): Promise<Result<TaskExtras>> {
  const [comments, checklist, subtasks] = await Promise.all([
    supabase.from('task_comments').select('id, user_id, content, created_at').eq('task_id', taskId).order('created_at'),
    supabase.from('task_checklist_items').select('id, title, is_completed').eq('task_id', taskId).order('created_at'),
    supabase.from('tasks').select('id, title, status').eq('parent_id', taskId).order('created_at'),
  ]);
  const error = comments.error ?? checklist.error ?? subtasks.error;
  if (error) return fail(error.message);
  return {
    ok: true,
    data: {
      comments: (comments.data ?? []) as TaskComment[],
      checklist: (checklist.data ?? []) as ChecklistItem[],
      subtasks: (subtasks.data ?? []) as Subtask[],
    },
  };
}

type TaskRef = { id: string; project_id: string; workspace_id: string | null };

export async function addComment(task: TaskRef, content: string, userId: string): Promise<Result> {
  const { error } = await supabase.from('task_comments').insert({
    task_id: task.id,
    workspace_id: task.workspace_id,
    project_id: task.project_id,
    user_id: userId,
    content: content.trim(),
  });
  return error ? fail(error.message) : done;
}

export async function deleteComment(id: string): Promise<Result> {
  const { data, error } = await supabase.from('task_comments').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  return data?.length ? done : fail('You can only delete your own comments');
}

export async function addChecklistItem(taskId: string, title: string): Promise<Result> {
  const { error } = await supabase.from('task_checklist_items').insert({ task_id: taskId, title: title.trim(), is_completed: false });
  return error ? fail(error.message) : done;
}

export async function setChecklistItem(id: string, isCompleted: boolean): Promise<Result> {
  const { data, error } = await supabase
    .from('task_checklist_items')
    .update({ is_completed: isCompleted })
    .eq('id', id)
    .select('id');
  if (error) return fail(error.message);
  return data?.length ? done : fail('You do not have permission to change this');
}

export async function deleteChecklistItem(id: string): Promise<Result> {
  const { data, error } = await supabase.from('task_checklist_items').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  return data?.length ? done : fail('You do not have permission to change this');
}

/** One level deep; the enforce_task_parent trigger is the authority. */
export async function addSubtask(parent: TaskRef, title: string, userId: string): Promise<Result> {
  const { error } = await supabase.from('tasks').insert({
    project_id: parent.project_id,
    parent_id: parent.id,
    title: title.trim(),
    status: 'backlog',
    priority: 'medium',
    created_by: userId,
  });
  return error ? fail(error.message) : done;
}
