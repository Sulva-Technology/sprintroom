/**
 * Weekly rhythms: habits that repeat on chosen weekdays. In the database a habit
 * done on three days is three weekly_rhythm_tasks rows sharing a title; the
 * editor works with one row per habit ("line").
 */
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Monday first, the order people plan a week in. Values are day_of_week (0 = Sunday). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export type RhythmTask = { id: string; title: string; day_of_week: number; reminder_time: string | null; created_at?: string | null };
export type Rhythm = { id: string; name: string; description: string | null; tasks: RhythmTask[] };
export type RhythmLine = {
  title: string;
  days: number[];
  reminder: string;
  /** The habit's title before this edit, so a rename keeps its streak. */
  was?: string;
};

export function toLines(tasks: RhythmTask[]): RhythmLine[] {
  const byTitle = new Map<string, RhythmLine>();
  for (const t of tasks) {
    const line = byTitle.get(t.title) ?? { title: t.title, days: [], reminder: '', was: t.title };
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
 * What to change so the stored rows match the edited lines. Rows that stay,
 * renamed ones included, are kept rather than recreated: every tick, and so
 * every streak, hangs off their ids. Same rule as the web's diffRhythmTasks
 * (lib/weekly-rhythm.ts).
 */
export function diffRhythmTasks(existing: RhythmTask[], lines: RhythmLine[]) {
  const titles = new Set(existing.map((t) => t.title));
  // The old name may be out of date, e.g. already renamed on the web.
  const renamedFrom = (l: RhythmLine) => (l.was && titles.has(l.was) ? l.was : null);
  const claims = new Map<string, WantedTask>();
  const insert: WantedTask[] = [];
  // Renamed habits first: a new habit may reuse the old name of one.
  for (const l of [...lines.filter(renamedFrom), ...lines.filter((x) => !renamedFrom(x))]) {
    const title = l.title.trim();
    if (!title) continue;
    for (const day of l.days) {
      const task = { title, day_of_week: day, reminder_time: parseTime(l.reminder) };
      const key = `${renamedFrom(l) ?? title}::${day}`;
      if (claims.has(key)) insert.push(task);
      else claims.set(key, task);
    }
  }
  const remove: string[] = [];
  const rename: { id: string; title: string }[] = [];
  const reminderChanges: { id: string; reminder_time: string | null }[] = [];
  for (const t of existing) {
    const key = `${t.title}::${t.day_of_week}`;
    const want = claims.get(key);
    if (!want) {
      remove.push(t.id);
      continue;
    }
    if (want.title !== t.title) rename.push({ id: t.id, title: want.title });
    if ((t.reminder_time?.slice(0, 5) ?? null) !== want.reminder_time) {
      reminderChanges.push({ id: t.id, reminder_time: want.reminder_time });
    }
    claims.delete(key);
  }
  insert.push(...claims.values());
  return { remove, rename, insert, reminderChanges };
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
