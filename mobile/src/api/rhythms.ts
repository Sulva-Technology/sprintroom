/** Weekly rhythms, on the same tables as app/actions/rhythm.ts. */
import { diffRhythmTasks, type Rhythm, type RhythmLine, type RhythmTask } from '@/core/rhythms';
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

const done: Result = { ok: true, data: undefined };
const fail = (error: string): Result<never> => ({ ok: false, error });

type TemplateRow = {
  id: string;
  name: string;
  description: string | null;
  weekly_rhythm_tasks: {
    id: string;
    title: string;
    day_of_week: number;
    task_reminders: { reminder_time: string; is_enabled: boolean | null }[];
  }[];
};

/** Rhythms are personal: every one the user has, whichever workspace is open. */
export async function listRhythms(userId: string): Promise<Result<Rhythm[]>> {
  const { data, error } = await supabase
    .from('weekly_rhythm_templates')
    .select('id, name, description, weekly_rhythm_tasks(id, title, day_of_week, task_reminders(reminder_time, is_enabled))')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) return fail(error.message);
  return {
    ok: true,
    data: ((data ?? []) as unknown as TemplateRow[]).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      tasks: r.weekly_rhythm_tasks.map(
        (t): RhythmTask => ({
          id: t.id,
          title: t.title,
          day_of_week: t.day_of_week,
          reminder_time: t.task_reminders.find((m) => m.is_enabled !== false)?.reminder_time ?? null,
        }),
      ),
    })),
  };
}

export async function listRhythmLogs(userId: string, dateKey: string): Promise<Result<string[]>> {
  const { data, error } = await supabase
    .from('weekly_rhythm_logs')
    .select('rhythm_task_id')
    .eq('user_id', userId)
    .eq('completed_at', dateKey);
  if (error) return fail(error.message);
  return { ok: true, data: (data ?? []).map((l) => l.rhythm_task_id as string) };
}

export async function setRhythmDone(userId: string, taskId: string, dateKey: string, isDone: boolean): Promise<Result> {
  const { error } = isDone
    ? await supabase
        .from('weekly_rhythm_logs')
        .upsert(
          { user_id: userId, rhythm_task_id: taskId, completed_at: dateKey },
          { onConflict: 'user_id,rhythm_task_id,completed_at', ignoreDuplicates: true },
        )
    : await supabase
        .from('weekly_rhythm_logs')
        .delete()
        .eq('user_id', userId)
        .eq('rhythm_task_id', taskId)
        .eq('completed_at', dateKey);
  return error ? fail(error.message) : done;
}

export async function saveRhythm(
  input: { existing: Rhythm | null; workspaceId: string; name: string; lines: RhythmLine[] },
  userId: string,
): Promise<Result> {
  let templateId = input.existing?.id;
  if (templateId) {
    const { error } = await supabase.from('weekly_rhythm_templates').update({ name: input.name.trim() }).eq('id', templateId);
    if (error) return fail(error.message);
  } else {
    const { data, error } = await supabase
      .from('weekly_rhythm_templates')
      .insert({ user_id: userId, workspace_id: input.workspaceId, name: input.name.trim() })
      .select('id')
      .single();
    if (error) return fail(error.message);
    templateId = data.id as string;
  }

  const { remove, insert, reminderChanges } = diffRhythmTasks(input.existing?.tasks ?? [], input.lines);
  const reminders: { user_id: string; rhythm_task_id: string; type: string; reminder_time: string; is_enabled: boolean }[] = [];
  const addReminder = (rhythm_task_id: string, reminder_time: string | null) => {
    if (reminder_time) reminders.push({ user_id: userId, rhythm_task_id, type: 'alarm', reminder_time, is_enabled: true });
  };

  if (insert.length) {
    const { data, error } = await supabase
      .from('weekly_rhythm_tasks')
      .insert(insert.map(({ title, day_of_week }) => ({ template_id: templateId, title, day_of_week })))
      .select('id, title, day_of_week');
    if (error) return fail(error.message);
    for (const row of data ?? []) {
      addReminder(row.id, insert.find((w) => w.title === row.title && w.day_of_week === row.day_of_week)?.reminder_time ?? null);
    }
  }
  if (reminderChanges.length) {
    const { error } = await supabase.from('task_reminders').delete().in('rhythm_task_id', reminderChanges.map((r) => r.id));
    if (error) return fail(error.message);
    for (const r of reminderChanges) addReminder(r.id, r.reminder_time);
  }
  if (reminders.length) {
    const { error } = await supabase.from('task_reminders').insert(reminders);
    if (error) return fail(error.message);
  }
  // Last, so a failure above never loses habits.
  if (remove.length) {
    const { error } = await supabase.from('weekly_rhythm_tasks').delete().in('id', remove);
    if (error) return fail(error.message);
  }
  return done;
}

export async function deleteRhythm(id: string): Promise<Result> {
  const { data, error } = await supabase.from('weekly_rhythm_templates').delete().eq('id', id).select('id');
  if (error) return fail(error.message);
  return data?.length ? done : fail('Rhythm not found');
}
