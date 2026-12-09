'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'

/**
 * Bulk edits. RLS decides what each row may do; a row the caller may not touch simply is not
 * updated (no error), so every action reports how many rows ACTUALLY changed, not how many were asked for.
 */

type BulkResult = { success: true; changed: number } | { success: false; error: { message: string } }

const MAX_BULK = 200
const ids = z.array(z.string().uuid()).min(1).max(MAX_BULK)

// 'blocked' needs a reason (one per task), so it is deliberately not a bulk status.
const patchSchema = z
  .object({
    status: z.enum(['backlog', 'today', 'doing', 'review', 'done']),
    priority: z.enum(['low', 'medium', 'high', 'urgent']),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update')

function revalidate(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}`)
  revalidatePath('/dashboard/projects')
  revalidatePath('/dashboard')
}

export async function bulkUpdateTasks(projectId: string, taskIds: string[], patch: unknown): Promise<BulkResult> {
  const parsedIds = ids.safeParse(taskIds)
  const parsedProject = z.string().uuid().safeParse(projectId)
  const parsedPatch = patchSchema.safeParse(patch)
  if (!parsedIds.success || !parsedProject.success) return { success: false, error: { message: 'Invalid selection' } }
  if (!parsedPatch.success) return { success: false, error: { message: parsedPatch.error.issues[0]?.message ?? 'Invalid update' } }

  const supabase = await createClient()
  const { data, error } = await supabase.from('tasks').update(parsedPatch.data).in('id', parsedIds.data).select('id')
  if (error) {
    console.error('Supabase error:', error)
    return { success: false, error: { message: 'A database error occurred' } }
  }
  revalidate(parsedProject.data)
  return { success: true, changed: data?.length ?? 0 }
}

export async function bulkAssignOwner(projectId: string, taskIds: string[], ownerId: string | null): Promise<BulkResult> {
  const parsedIds = ids.safeParse(taskIds)
  const parsedProject = z.string().uuid().safeParse(projectId)
  const parsedOwner = z.string().uuid().nullable().safeParse(ownerId)
  if (!parsedIds.success || !parsedProject.success || !parsedOwner.success) return { success: false, error: { message: 'Invalid selection' } }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: { message: 'Not authenticated' } }

  const { data, error } = await supabase
    .from('tasks')
    .update({ owner_id: parsedOwner.data })
    .in('id', parsedIds.data)
    .select('id, project_id, workspace_id')
  if (error) {
    console.error('Supabase error:', error)
    return { success: false, error: { message: 'A database error occurred' } }
  }

  // Same best-effort activity entry the single-task assignment writes; a feed failure must not undo the assignment.
  if (data && data.length > 0) {
    await supabase.from('task_activity').insert(
      data.map((t) => ({
        task_id: t.id,
        project_id: t.project_id,
        workspace_id: t.workspace_id,
        user_id: user.id,
        type: parsedOwner.data ? 'assigned' : 'unassigned',
        body: parsedOwner.data,
      }))
    )
  }

  revalidate(parsedProject.data)
  return { success: true, changed: data?.length ?? 0 }
}

export async function bulkDeleteTasks(projectId: string, taskIds: string[]): Promise<BulkResult> {
  const parsedIds = ids.safeParse(taskIds)
  const parsedProject = z.string().uuid().safeParse(projectId)
  if (!parsedIds.success || !parsedProject.success) return { success: false, error: { message: 'Invalid selection' } }

  const supabase = await createClient()
  const { data, error } = await supabase.from('tasks').delete().in('id', parsedIds.data).select('id')
  if (error) {
    console.error('Supabase error:', error)
    return { success: false, error: { message: 'A database error occurred' } }
  }
  revalidate(parsedProject.data)
  return { success: true, changed: data?.length ?? 0 }
}
