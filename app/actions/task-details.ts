'use server'

import { validateComment } from '@/lib/tasks/mentions'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { pickUpdatableTaskFields } from '@/lib/tasks/updatable-fields'

export async function updateTask(id: string, data: unknown, projectId: string) {
  const supabase = await createClient()

  // Never hand a client object straight to .update(): workspace_id/project_id/
  // created_by are tenancy columns and must not be client-writable.
  const fields = pickUpdatableTaskFields(data)
  if (!fields.ok) return { error: fields.error }

  const { error } = await supabase.from('tasks').update(fields.data).eq('id', id)
  if (error) return { error: error.message }
  
  revalidatePath(`/dashboard/projects/${projectId}`)
  revalidatePath('/dashboard')
  return { success: true }
}

export async function addChecklistItem(taskId: string, title: string, projectId: string) {
  const supabase = await createClient()
  const { error } = await supabase.from('task_checklist_items').insert({
    task_id: taskId,
    title,
    is_completed: false
  })
  if (error) return { error: error.message }
  
  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}

export async function toggleChecklistItem(id: string, isCompleted: boolean, projectId: string) {
  const supabase = await createClient()
  const { error } = await supabase.from('task_checklist_items').update({ is_completed: isCompleted }).eq('id', id)
  if (error) return { error: error.message }
  
  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}

export async function deleteChecklistItem(id: string, projectId: string) {
  const supabase = await createClient()
  const { error } = await supabase.from('task_checklist_items').delete().eq('id', id)
  if (error) return { error: error.message }
  
  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}

export async function addComment(taskId: string, content: string, projectId: string) {
  const checked = validateComment(typeof content === 'string' ? content : '')
  if (!checked.ok) return { error: checked.error }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: task } = await supabase
    .from('tasks')
    .select('workspace_id, project_id')
    .eq('id', taskId)
    .single()
  // Without the task we would insert a comment with no workspace; RLS would refuse it with an opaque message.
  if (!task) return { error: 'Task not found' }

  // Mentions travel inside the content as tokens; the database trigger turns them into notifications for members.
  const { error } = await supabase.from('task_comments').insert({
    task_id: taskId,
    workspace_id: task.workspace_id,
    project_id: task.project_id || projectId,
    user_id: user.id,
    content: checked.content,
  })
  if (error) return { error: 'Could not post the comment' }

  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}

/**
 * Edit your own comment. The database lets only the author (while still an editor) change the words, and stamps
 * edited_at itself; a forbidden update matches zero rows rather than erroring, so ask for the row back.
 * Editing does not notify anyone again (notifications fire when a comment is first posted).
 */
export async function updateComment(commentId: string, content: string, projectId: string) {
  const checked = validateComment(typeof content === 'string' ? content : '')
  if (!checked.ok) return { error: checked.error }
  if (typeof commentId !== 'string' || commentId.length === 0) return { error: 'Invalid comment' }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('task_comments')
    .update({ content: checked.content })
    .eq('id', commentId)
    .select('id')
  if (error) return { error: 'Could not save your edit' }
  if (!data || data.length === 0) return { error: 'You can only edit your own comments' }

  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}

/** Delete your own comment, or any comment if you are an admin. Zero rows deleted means "not allowed". */
export async function deleteComment(commentId: string, projectId: string) {
  if (typeof commentId !== 'string' || commentId.length === 0) return { error: 'Invalid comment' }

  const supabase = await createClient()
  const { data, error } = await supabase.from('task_comments').delete().eq('id', commentId).select('id')
  if (error) return { error: 'Could not delete the comment' }
  if (!data || data.length === 0) return { error: 'You can only delete your own comments' }

  revalidatePath(`/dashboard/projects/${projectId}`)
  return { success: true }
}
