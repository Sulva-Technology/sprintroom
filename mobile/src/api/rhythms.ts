/** Weekly rhythms, on the same tables as app/actions/rhythm.ts. */
import { buildHabits, type Habit, type HabitLog } from '@/core/habits';
import { diffRhythmTasks, type Rhythm, type RhythmLine, type RhythmTask } from '@/core/rhythms';
import { dateKeyInTimeZone, deviceTimeZone } from '@/core/tasks';
import { local, newId } from '@/offline';

import { done, fail, newestFirst, ok, type Result } from './result';

type TemplateRow = { id: string; name: string; description: string | null; created_at: string };
type ReminderRow = { id: string; reminder_time: string; is_enabled: boolean | null };

/** Rhythms are personal: every one the user has, whichever workspace is open. */
export async function listRhythms(userId: string): Promise<Result<Rhythm[]>> {
  return ok(
    newestFirst(local().where<TemplateRow>('weekly_rhythm_templates', { user_id: userId }), 'created_at').map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description ?? null,
      tasks: local()
        .where<Omit<RhythmTask, 'reminder_time'>>('weekly_rhythm_tasks', { template_id: r.id })
        .map((t) => ({
          id: t.id,
          title: t.title,
          day_of_week: t.day_of_week,
          created_at: t.created_at ?? null,
          reminder_time:
            local()
              .where<ReminderRow>('task_reminders', { rhythm_task_id: t.id })
              .find((m) => m.is_enabled !== false)?.reminder_time ?? null,
        })),
    })),
  );
}

/** Every habit with its streak, rhythm by rhythm. Days are the phone's own, like the reminders. */
export async function listHabits(userId: string, todayKey: string): Promise<Result<{ rhythm: Rhythm; habits: Habit[] }[]>> {
  const rhythms = await listRhythms(userId);
  if (!rhythms.ok) return rhythms;
  const logs = local().where<HabitLog>('weekly_rhythm_logs', { user_id: userId });
  const zone = deviceTimeZone();
  const dayOf = (iso: string) => dateKeyInTimeZone(new Date(iso), zone);
  return ok(rhythms.data.map((rhythm) => ({ rhythm, habits: buildHabits({ id: rhythm.id, rows: rhythm.tasks }, logs, todayKey, dayOf) })));
}

export async function setRhythmDone(userId: string, taskId: string, dateKey: string, isDone: boolean): Promise<Result> {
  const key = { user_id: userId, rhythm_task_id: taskId, completed_at: dateKey };
  const label = `Habit "${local().get<{ title: string }>('weekly_rhythm_tasks', taskId)?.title ?? 'check-off'}"`;
  const logs = local().where<{ id: string }>('weekly_rhythm_logs', key);
  if (isDone && logs.length === 0) local().insert('weekly_rhythm_logs', { id: newId(), ...key }, label);
  if (!isDone) for (const l of logs) local().remove('weekly_rhythm_logs', l.id, label);
  return done;
}

export async function saveRhythm(
  input: { existing: Rhythm | null; workspaceId: string; name: string; lines: RhythmLine[] },
  userId: string,
): Promise<Result> {
  const name = input.name.trim();
  const label = `Rhythm "${name}"`;
  const templateId = input.existing?.id ?? newId();
  if (!input.existing) {
    local().insert(
      'weekly_rhythm_templates',
      { id: templateId, user_id: userId, workspace_id: input.workspaceId, name, created_at: new Date().toISOString() },
      label,
    );
  } else if (name !== input.existing.name) {
    local().update('weekly_rhythm_templates', templateId, { name }, label);
  }

  const { remove, rename, insert, reminderChanges } = diffRhythmTasks(input.existing?.tasks ?? [], input.lines);
  for (const { id, title } of rename) local().update('weekly_rhythm_tasks', id, { title }, label);
  const remind = (rhythm_task_id: string, reminder_time: string | null) => {
    if (reminder_time) {
      local().insert('task_reminders', { id: newId(), user_id: userId, rhythm_task_id, type: 'alarm', reminder_time, is_enabled: true }, label);
    }
  };
  for (const { title, day_of_week, reminder_time } of insert) {
    const id = newId();
    local().insert('weekly_rhythm_tasks', { id, template_id: templateId, title, day_of_week }, label);
    remind(id, reminder_time);
  }
  for (const { id, reminder_time } of reminderChanges) {
    for (const r of local().where<ReminderRow>('task_reminders', { rhythm_task_id: id })) local().remove('task_reminders', r.id, label);
    remind(id, reminder_time);
  }
  for (const id of remove) local().remove('weekly_rhythm_tasks', id, label);
  return done;
}

export async function deleteRhythm(id: string): Promise<Result> {
  const rhythm = local().get<TemplateRow>('weekly_rhythm_templates', id);
  if (!rhythm) return fail('Rhythm not found');
  local().remove('weekly_rhythm_templates', id, `Rhythm "${rhythm.name}"`);
  return done;
}
