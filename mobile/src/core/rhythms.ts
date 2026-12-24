/**
 * Weekly rhythms: habits that repeat on chosen weekdays. In the database a habit
 * done on three days is three weekly_rhythm_tasks rows sharing a title; the
 * editor works with one row per habit ("line").
 */
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Monday first, the order people plan a week in. Values are day_of_week (0 = Sunday). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export type RhythmTask = { id: string; title: string; day_of_week: number; reminder_time: string | null };
export type Rhythm = { id: string; name: string; description: string | null; tasks: RhythmTask[] };
export type RhythmLine = { title: string; days: number[]; reminder: string };

export function toLines(tasks: RhythmTask[]): RhythmLine[] {
  const byTitle = new Map<string, RhythmLine>();
  for (const t of tasks) {
    const line = byTitle.get(t.title) ?? { title: t.title, days: [], reminder: '' };
    if (!line.days.includes(t.day_of_week)) line.days.push(t.day_of_week);
    if (!line.reminder && t.reminder_time) line.reminder = t.reminder_time.slice(0, 5);
    byTitle.set(t.title, line);
  }
  return Array.from(byTitle.values());
}

/** `HH:MM` in 24-hour time, or null if it isn't one. Accepts `7:05`. */
export function parseTime(input: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** First problem with a rhythm the user is about to save, or null. */
export function rhythmProblem(name: string, lines: RhythmLine[]): string | null {
  if (!name.trim()) return 'Give the rhythm a name.';
  const filled = lines.filter((l) => l.title.trim());
  if (filled.length === 0) return 'Add at least one habit.';
  const seen = new Set<string>();
  for (const l of filled) {
    const title = l.title.trim();
    if (seen.has(title)) return `"${title}" is listed twice. Put all its days on one line.`;
    seen.add(title);
    if (l.days.length === 0) return `Pick at least one day for "${title}".`;
    if (l.reminder.trim() && !parseTime(l.reminder)) return `Use a time like 07:30 for "${title}".`;
  }
  return null;
}

export type WantedTask = { title: string; day_of_week: number; reminder_time: string | null };

/**
 * What to change so the stored rows match the edited lines. Rows that stay are
 * kept rather than recreated, because completion history hangs off their ids.
 */
export function diffRhythmTasks(existing: RhythmTask[], lines: RhythmLine[]) {
  const wanted = new Map<string, WantedTask>();
  for (const l of lines) {
    const title = l.title.trim();
    if (!title) continue;
    for (const day of l.days) {
      wanted.set(`${title}::${day}`, { title, day_of_week: day, reminder_time: parseTime(l.reminder) });
    }
  }
  const remove: string[] = [];
  const reminderChanges: { id: string; reminder_time: string | null }[] = [];
  for (const t of existing) {
    const key = `${t.title}::${t.day_of_week}`;
    const want = wanted.get(key);
    if (!want) {
      remove.push(t.id);
      continue;
    }
    if ((t.reminder_time?.slice(0, 5) ?? null) !== want.reminder_time) {
      reminderChanges.push({ id: t.id, reminder_time: want.reminder_time });
    }
    wanted.delete(key);
  }
  return { remove, insert: Array.from(wanted.values()), reminderChanges };
}

export function weekdayOf(dateKey: string): number {
  return new Date(`${dateKey}T12:00:00.000Z`).getUTCDay();
}

/** iOS keeps at most 64 pending notifications per app; leave room for focus alarms. */
export const MAX_RHYTHM_REMINDERS = 50;

/** One weekly OS notification per day + time, naming every habit due then. */
export function rhythmReminders(rhythms: Rhythm[]): { weekday: number; hour: number; minute: number; body: string }[] {
  const slots = new Map<string, { weekday: number; hour: number; minute: number; titles: string[] }>();
  for (const r of rhythms) {
    for (const t of r.tasks) {
      const time = t.reminder_time ? parseTime(t.reminder_time.slice(0, 5)) : null;
      if (!time) continue;
      const [hour, minute] = time.split(':').map(Number);
      const key = `${t.day_of_week}-${time}`;
      const slot = slots.get(key) ?? { weekday: t.day_of_week + 1, hour, minute, titles: [] };
      slot.titles.push(t.title);
      slots.set(key, slot);
    }
  }
  return Array.from(slots.values())
    .slice(0, MAX_RHYTHM_REMINDERS)
    .map(({ titles, ...slot }) => ({ ...slot, body: titles.join(', ') }));
}
