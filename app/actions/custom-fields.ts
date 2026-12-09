'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { FIELD_TYPES, friendlyFieldError, parseOptions, validateFieldName, validateFieldValue, type FieldDef, type FieldType } from '@/lib/tasks/custom-fields'

/**
 * Custom fields. RLS decides who may define (workspace admins) and set values (editors); the table triggers validate
 * every value against its field's type. These actions validate input shape for friendly messages and never take a
 * workspace id from the client: it is read from the project the caller is looking at.
 */

type Result = { success: true } | { success: false; error: { message: string } }
const fail = (message: string): Result => ({ success: false, error: { message } })

const uuid = z.string().uuid()

function revalidate(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}`)
}

export async function createCustomField(projectId: string, name: string, type: FieldType, optionsText = ''): Promise<Result> {
  if (!uuid.safeParse(projectId).success || !FIELD_TYPES.includes(type)) return fail('Invalid input')

  const supabase = await createClient()
  const { data: project } = await supabase.from('projects').select('workspace_id').eq('id', projectId).maybeSingle()
  if (!project) return fail('Project not found')

  const { data: existing } = await supabase.from('custom_fields').select('name').eq('workspace_id', project.workspace_id)
  const checkedName = validateFieldName(name, existing ?? [])
  if (!checkedName.ok) return fail(checkedName.error)

  let options: string[] = []
  if (type === 'dropdown') {
    const parsed = parseOptions(optionsText)
    if (!parsed.ok) return fail(parsed.error)
    options = parsed.options
  }

  const { error } = await supabase.from('custom_fields').insert({ workspace_id: project.workspace_id, name: checkedName.name, field_type: type, options })
  if (error) return fail(friendlyFieldError(error))
  revalidate(projectId)
  return { success: true }
}

export async function deleteCustomField(projectId: string, fieldId: string): Promise<Result> {
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(fieldId).success) return fail('Invalid input')
  const supabase = await createClient()
  // RLS makes a forbidden delete match zero rows, not an error.
  const { data, error } = await supabase.from('custom_fields').delete().eq('id', fieldId).select('id')
  if (error) return fail(friendlyFieldError(error))
  if (!data || data.length === 0) return fail('Only workspace admins can delete fields')
  revalidate(projectId)
  return { success: true }
}

/** Set a value (any type), or clear it with null. */
export async function setCustomValue(projectId: string, taskId: string, fieldId: string, value: unknown): Promise<Result> {
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(taskId).success || !uuid.safeParse(fieldId).success) return fail('Invalid input')

  const supabase = await createClient()

  if (value === null) {
    // Clearing a value that is not set is a no-op, so zero rows is fine here.
    const { error } = await supabase.from('task_custom_values').delete().eq('task_id', taskId).eq('field_id', fieldId)
    if (error) return fail(friendlyFieldError(error))
    revalidate(projectId)
    return { success: true }
  }

  const { data: field } = await supabase.from('custom_fields').select('id, name, field_type, options').eq('id', fieldId).maybeSingle()
  if (!field) return fail('Field not found')
  const checked = validateFieldValue(field as Pick<FieldDef, 'field_type' | 'options'>, value)
  if (!checked.ok) return fail(checked.error)

  const { data, error } = await supabase
    .from('task_custom_values')
    .upsert({ task_id: taskId, field_id: fieldId, value: checked.value }, { onConflict: 'task_id,field_id' })
    .select('task_id')
  if (error) return fail(friendlyFieldError(error))
  if (!data || data.length === 0) return fail('You do not have permission to change this')
  revalidate(projectId)
  return { success: true }
}
