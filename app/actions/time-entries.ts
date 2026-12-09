'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { MAX_ENTRY_MINUTES } from '@/lib/tasks/time'
import { friendlyTimeError } from '@/lib/tasks/time-errors'

/**
 * Manual time entries. RLS decides who may log and remove (editors, as themselves; authors or
 * admins to remove) and the table's constraints and trigger enforce the shape; these actions
 * validate input and turn failures into something a person can act on.
 */

type Result = { success: true } | { success: false; error: { message: string } }
const fail = (message: string): Result => ({ success: false, error: { message } })

const logSchema = z.object({
  taskId: z.string().uuid(),
  projectId: z.string().uuid(),
  minutes: z.number().int().min(1, 'Enter a duration of at least 1 minute').max(MAX_ENTRY_MINUTES, 'An entry cannot be longer than 24 hours'),
  // A real calendar date, not just a shaped string.
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date')
    .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'Invalid date')
    .optional(),
  note: z.string().trim().max(500, 'Note is too long (500 characters max)').optional(),
})

export async function logTime(taskId: string, projectId: string, minutes: number, opts: { entryDate?: string; note?: string } = {}): Promise<Result> {
  const parsed = logSchema.safeParse({ taskId, projectId, minutes, entryDate: opts.entryDate, note: opts.note || undefined })
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid input')

  const supabase = await createClient()
  // workspace_id (trigger) and user_id (default auth.uid(), checked by RLS) are deliberately not sent.
  const { error } = await supabase.from('time_entries').insert({
    task_id: parsed.data.taskId,
    minutes: parsed.data.minutes,
    ...(parsed.data.entryDate ? { entry_date: parsed.data.entryDate } : {}),
    note: parsed.data.note ?? null,
  })
  if (error) return fail(friendlyTimeError(error))

  revalidatePath(`/dashboard/projects/${parsed.data.projectId}`)
  return { success: true }
}

const removeSchema = z.object({ id: z.string().uuid(), projectId: z.string().uuid() })

export async function deleteTimeEntry(id: string, projectId: string): Promise<Result> {
  const parsed = removeSchema.safeParse({ id, projectId })
  if (!parsed.success) return fail('Invalid input')

  const supabase = await createClient()
  // RLS turns a forbidden delete into zero rows, not an error - ask for the row back.
  const { data, error } = await supabase.from('time_entries').delete().eq('id', parsed.data.id).select('id')
  if (error) return fail(friendlyTimeError(error))
  if (!data || data.length === 0) return fail('You can only remove your own time entries')

  revalidatePath(`/dashboard/projects/${parsed.data.projectId}`)
  return { success: true }
}
