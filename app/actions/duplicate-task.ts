'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { buildDuplicate, buildSubtaskCopies } from '@/lib/tasks/duplicate'

type Result =
  | { success: true; id: string; warning?: string }
  | { success: false; error: { message: string } }

const schema = z.object({ taskId: z.string().uuid(), projectId: z.string().uuid() })

/**
 * Copy a task (and, for a top-level task, its subtasks and labels). RLS decides whether the caller may read the
 * source and create tasks; a failure after the main copy exists is reported as a warning rather than an error,
 * because the new task is real and the user should be told exactly what is missing from it.
 */
export async function duplicateTask(taskId: string, projectId: string): Promise<Result> {
  const parsed = schema.safeParse({ taskId, projectId })
  if (!parsed.success) return { success: false, error: { message: 'Invalid input' } }

  const supabase = await createClient()
  const { data: source, error: readError } = await supabase
    .from('tasks')
    .select('title, description, priority, deadline, owner_id, estimate_pomodoros, project_id, parent_id')
    .eq('id', parsed.data.taskId)
    .maybeSingle()
  if (readError) return { success: false, error: { message: 'A database error occurred' } }
  if (!source) return { success: false, error: { message: 'Task not found' } }

  const { data: created, error: insertError } = await supabase.from('tasks').insert(buildDuplicate(source)).select('id').single()
  if (insertError || !created) {
    const denied = insertError?.code === '42501' || /row-level security/i.test(insertError?.message ?? '')
    return { success: false, error: { message: denied ? 'You do not have permission to create tasks here' : 'Could not duplicate the task' } }
  }

  const missing: string[] = []

  const { data: labelRows, error: labelReadError } = await supabase.from('task_labels').select('label_id').eq('task_id', parsed.data.taskId)
  if (labelReadError) missing.push('labels')
  else if (labelRows && labelRows.length > 0) {
    const { error } = await supabase.from('task_labels').insert(labelRows.map((r: { label_id: string }) => ({ task_id: created.id, label_id: r.label_id })))
    if (error) missing.push('labels')
  }

  if (!source.parent_id) {
    const { data: children, error: childReadError } = await supabase.from('tasks').select('title').eq('parent_id', parsed.data.taskId).order('created_at', { ascending: true })
    if (childReadError) missing.push('subtasks')
    else {
      const copies = buildSubtaskCopies(source, children ?? [], created.id, source.project_id)
      if (copies.length > 0) {
        const { error } = await supabase.from('tasks').insert(copies)
        if (error) missing.push('subtasks')
      }
    }
  }

  revalidatePath(`/dashboard/projects/${parsed.data.projectId}`)
  revalidatePath('/dashboard')
  return missing.length > 0
    ? { success: true, id: created.id, warning: `Duplicated, but the ${missing.join(' and ')} could not be copied` }
    : { success: true, id: created.id }
}
