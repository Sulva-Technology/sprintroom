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
