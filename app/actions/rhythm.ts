'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { diffRhythmTasks } from '@/lib/weekly-rhythm'
import { HISTORY_DAYS, shiftDay, type HabitLog } from '@/lib/habits'

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/

const createRhythmSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1, 'Name is required').max(100),
  description: z.string().max(500).optional(),
  workspace_id: z.string().uuid().optional().nullable(),
  tasks: z.array(z.object({
    title: z.string().min(1),
    day_of_week: z.number().min(0).max(6),
    // Optional daily reminder time, 'HH:MM'.
    reminder_time: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
    // The habit's title before this edit, so a rename keeps its history.
    was: z.string().optional().nullable()
  }))
})

export async function getRhythms(workspaceId?: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  let query = supabase
    .from('weekly_rhythm_templates')
    .select('*, weekly_rhythm_tasks(*, task_reminders(reminder_time, is_enabled))')
    .eq('user_id', user.id)

  if (workspaceId) {
    query = query.eq('workspace_id', workspaceId)
  }

  const { data, error } = await query.order('created_at', { ascending: false })
  
  if (error) {
    console.error('Error fetching rhythms:', error)
    return []
  }

  return data
}

export async function saveRhythmTemplate(data: any) {
  const validated = createRhythmSchema.safeParse(data)
  if (!validated.success) {
    return { success: false, error: 'Invalid input' }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const { id, name, description, workspace_id } = validated.data
  const { data: template, error: tError } = id
    ? await supabase
        .from('weekly_rhythm_templates')
        .update({ name, description: description ?? null })
        .eq('id', id)
        .eq('user_id', user.id)
        .select()
        .maybeSingle()
    : await supabase
        .from('weekly_rhythm_templates')
        .insert({ user_id: user.id, workspace_id, name, description })
        .select()
        .single()

  if (tError) return { success: false, error: tError.message }
  if (!template) return { success: false, error: 'Rhythm not found' }

  let existing: { id: string; title: string; day_of_week: number; reminder_time: string | null }[] = []
  if (id) {
    const { data, error } = await supabase
      .from('weekly_rhythm_tasks')
      .select('id, title, day_of_week, task_reminders(reminder_time, is_enabled)')
      .eq('template_id', id)
    if (error) return { success: false, error: error.message }
    existing = (data ?? []).map((t: any) => ({
      id: t.id,
      title: t.title,
      day_of_week: t.day_of_week,
      reminder_time: t.task_reminders?.find((r: any) => r.is_enabled !== false)?.reminder_time ?? null,
    }))
  }

  // Never delete and recreate rows that stay: ticks cascade with them.
  const { remove, rename, remind, insert } = diffRhythmTasks(
    existing,
    validated.data.tasks.map((t) => ({ ...t, reminder_time: t.reminder_time || null })),
  )

  for (const { id: taskId, title } of rename) {
    const { error } = await supabase.from('weekly_rhythm_tasks').update({ title }).eq('id', taskId)
    if (error) return { success: false, error: error.message }
  }

  if (insert.length > 0) {
    const { data: inserted, error } = await supabase
      .from('weekly_rhythm_tasks')
      .insert(insert.map((t) => ({ template_id: template.id, title: t.title, day_of_week: t.day_of_week })))
      .select('id, title, day_of_week')
    if (error) return { success: false, error: error.message }
    for (const row of inserted ?? []) {
      const task = insert.find((t) => t.title === row.title && t.day_of_week === row.day_of_week)
      if (task?.reminder_time) remind.push({ id: row.id, reminder_time: task.reminder_time })
    }
  }

  if (remove.length > 0) {
    const { error } = await supabase.from('weekly_rhythm_tasks').delete().in('id', remove)
    if (error) return { success: false, error: error.message }
  }

  if (remind.length > 0) {
    const { error: clearError } = await supabase.from('task_reminders').delete().in('rhythm_task_id', remind.map((r) => r.id))
    const times = remind.filter((r) => r.reminder_time)
    const { error: remindersError } = !clearError && times.length > 0
      ? await supabase.from('task_reminders').insert(
          times.map((r) => ({ user_id: user.id, rhythm_task_id: r.id, type: 'alarm', reminder_time: r.reminder_time, is_enabled: true })),
        )
      : { error: clearError }
    // Don't fail the whole save if reminders can't be written.
    if (remindersError) console.error('Error saving rhythm reminders:', remindersError)
  }

  revalidatePath('/dashboard')
  revalidatePath('/dashboard/rhythms')
  return { success: true, template }
}

/**
 * Every rhythm task scheduled for today that the user has not logged yet —
 * regardless of whether it has an explicit reminder time. Drives the hourly
 * "clear your rhythm" nudge.
 *
 * The day is passed in by the caller because the window is device-local: the
 * server may be in a different timezone than the user.
 */
export async function getTodaysOpenRhythmTasks(dayOfWeek: number, dateKey: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) return []
  if (!DATE_KEY.test(dateKey)) return []

  const { data, error } = await supabase
    .from('weekly_rhythm_tasks')
    .select('id, title, weekly_rhythm_templates!inner(name, user_id)')
    .eq('day_of_week', dayOfWeek)
    .eq('weekly_rhythm_templates.user_id', user.id)

  if (error) {
    console.error('Error fetching today\'s rhythm tasks:', error)
    return []
  }

  const tasks = data || []
  if (tasks.length === 0) return []

  const { data: logs } = await supabase
    .from('weekly_rhythm_logs')
    .select('rhythm_task_id')
    .eq('user_id', user.id)
    .eq('completed_at', dateKey)
    .in('rhythm_task_id', tasks.map((task: any) => task.id))

  const completed = new Set((logs || []).map((log: any) => log.rhythm_task_id))

  return tasks
    .filter((task: any) => !completed.has(task.id))
    .map((task: any) => ({
      id: task.id,
      title: task.title || 'Rhythm task',
      rhythmName: task.weekly_rhythm_templates?.name || null,
    }))
}

/**
 * Reminders due today for the current user: rhythm tasks scheduled for today's
 * weekday that have an enabled reminder and haven't been completed yet. The day
 * comes from the caller, for the same reason as above.
 */
export async function getTodaysReminders(dayOfWeek: number, dateKey: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) return []
  if (!DATE_KEY.test(dateKey)) return []

  const { data, error } = await supabase
    .from('task_reminders')
    .select('id, reminder_time, rhythm_task_id, weekly_rhythm_tasks!inner(title, day_of_week, weekly_rhythm_templates!inner(name))')
    .eq('user_id', user.id)
    .eq('is_enabled', true)
    .eq('weekly_rhythm_tasks.day_of_week', dayOfWeek)

  if (error) {
    console.error('Error fetching reminders:', error)
    return []
  }

  const reminders = data || []
  if (reminders.length === 0) return []

  // Drop reminders for tasks already completed today.
  const taskIds = reminders.map((r: any) => r.rhythm_task_id)
  const { data: logs } = await supabase
    .from('weekly_rhythm_logs')
    .select('rhythm_task_id')
    .eq('user_id', user.id)
    .eq('completed_at', dateKey)
    .in('rhythm_task_id', taskIds)

  const completed = new Set((logs || []).map((l: any) => l.rhythm_task_id))

  return reminders
    .filter((r: any) => !completed.has(r.rhythm_task_id))
    .map((r: any) => ({
      id: r.id,
      rhythmTaskId: r.rhythm_task_id,
      time: (r.reminder_time || '').slice(0, 5), // 'HH:MM'
      title: r.weekly_rhythm_tasks?.title || 'Rhythm task',
      rhythmName: r.weekly_rhythm_tasks?.weekly_rhythm_templates?.name || null,
    }))
}

export async function toggleRhythmCompletion(rhythmTaskId: string, date: string, note?: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  // Check if log exists
  const { data: existing } = await supabase
    .from('weekly_rhythm_logs')
    .select('id')
    .eq('rhythm_task_id', rhythmTaskId)
    .eq('completed_at', date)
    .single()

  if (existing) {
    // Uncheck
    const { error } = await supabase.from('weekly_rhythm_logs').delete().eq('id', existing.id)
    if (error) return { success: false, error: error.message }
  } else {
    // Check
    const { error } = await supabase.from('weekly_rhythm_logs').insert({
      user_id: user.id,
      rhythm_task_id: rhythmTaskId,
      completed_at: date,
      proof_note: note
    })
    if (error) return { success: false, error: error.message }
  }

  revalidatePath('/dashboard')
  revalidatePath('/dashboard/rhythms')
  return { success: true }
}

/**
 * Tick or untick one habit for a day. Says what the result should be, so a
 * second tap, or a tick already made on the phone, can't flip it back.
 */
export async function setRhythmDone(rhythmTaskId: string, date: string, isDone: boolean) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }
  if (!DATE_KEY.test(date)) return { success: false, error: 'Invalid date' }

  const key = { user_id: user.id, rhythm_task_id: rhythmTaskId, completed_at: date }
  const { error } = isDone
    ? await supabase.from('weekly_rhythm_logs').upsert(key, { onConflict: 'user_id,rhythm_task_id,completed_at', ignoreDuplicates: true })
    : await supabase.from('weekly_rhythm_logs').delete().match(key)
  if (error) return { success: false, error: error.message }

  revalidatePath('/dashboard')
  revalidatePath('/dashboard/rhythms')
  return { success: true }
}

export async function getWeeklyRhythmLogs(startDate: string, endDate: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data, error } = await supabase
    .from('weekly_rhythm_logs')
    .select('*')
    .eq('user_id', user.id)
    .gte('completed_at', startDate)
    .lte('completed_at', endDate)

  if (error) {
    console.error('Error fetching rhythm logs:', error)
    return []
  }

  return data
}

/** Every tick streaks can see, a page at a time: the API returns at most 1000 rows. */
export async function getHabitLogs(todayKey: string): Promise<HabitLog[]> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const PAGE = 1000
  const logs: HabitLog[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('weekly_rhythm_logs')
      .select('rhythm_task_id, completed_at')
      .eq('user_id', user.id)
      .gte('completed_at', shiftDay(todayKey, -HISTORY_DAYS))
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) {
      console.error('Error fetching habit history:', error)
      return logs
    }
    logs.push(...data)
    if (data.length < PAGE) return logs
  }
}

export async function deleteRhythmTemplate(id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  const { error } = await supabase
    .from('weekly_rhythm_templates')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) return { success: false, error: error.message }

  revalidatePath('/dashboard')
  revalidatePath('/dashboard/rhythms')
  return { success: true }
}
