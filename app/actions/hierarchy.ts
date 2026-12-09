'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { friendlyHierarchyError } from '@/lib/tasks/hierarchy-errors'

/**
 * Subtasks and dependencies. Authorization is the database's job: RLS decides who may
 * write, and the triggers in 20261209100000_subtasks_dependencies.sql enforce the
 * structure (same project, one level deep, no loops). These actions validate input
 * shape and translate failures; they do not duplicate those rules.
 */

type Result = { success: true } | { success: false; error: { message: string } }

const fail = (message: string): Result => ({ success: false, error: { message } })

function revalidate(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}`)
  revalidatePath('/dashboard')
}

const createSubtaskSchema = z.object({
  parentId: z.string().uuid(),
  projectId: z.string().uuid(),
  title: z.string().trim().min(1, 'Title is required').max(200),
})

export async function createSubtask(parentId: string, title: string, projectId: string): Promise<Result> {
  const parsed = createSubtaskSchema.safeParse({ parentId, title, projectId })
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input')

  const supabase = await createClient()
  // The subtask lives in the parent's project; read it from the parent rather than trusting the caller.
  const { data: parent, error: parentError } = await supabase.from('tasks').select('id, project_id').eq('id', parsed.data.parentId).single()
  if (parentError || !parent) return fail('Parent task not found')

  const { error } = await supabase.from('tasks').insert({
    project_id: parent.project_id,
    parent_id: parent.id,
    title: parsed.data.title,
    status: 'backlog',
    priority: 'medium',
  })
  if (error) return fail(friendlyHierarchyError(error))

  revalidate(parsed.data.projectId)
  return { success: true }
}

const dependencySchema = z.object({
  taskId: z.string().uuid(),
  dependsOnId: z.string().uuid(),
  projectId: z.string().uuid(),
})

export async function addDependency(taskId: string, dependsOnId: string, projectId: string): Promise<Result> {
  const parsed = dependencySchema.safeParse({ taskId, dependsOnId, projectId })
  if (!parsed.success) return fail('Invalid input')

  const supabase = await createClient()
  // workspace_id is derived by a trigger and deliberately not sent.
  const { error } = await supabase.from('task_dependencies').insert({
    task_id: parsed.data.taskId,
    depends_on_id: parsed.data.dependsOnId,
  })
  if (error) return fail(friendlyHierarchyError(error))

  revalidate(parsed.data.projectId)
  return { success: true }
}

const removeDependencySchema = z.object({ id: z.string().uuid(), projectId: z.string().uuid() })

export async function removeDependency(id: string, projectId: string): Promise<Result> {
  const parsed = removeDependencySchema.safeParse({ id, projectId })
  if (!parsed.success) return fail('Invalid input')

  const supabase = await createClient()
  // RLS makes a forbidden delete match zero rows rather than error, so ask for the deleted row back.
  const { data, error } = await supabase.from('task_dependencies').delete().eq('id', parsed.data.id).select('id')
  if (error) return fail(friendlyHierarchyError(error))
  if (!data || data.length === 0) return fail('You do not have permission to change this')

  revalidate(parsed.data.projectId)
  return { success: true }
}
