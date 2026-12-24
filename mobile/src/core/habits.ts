/**
 * Streaks, the four-week chain and "never miss twice".
 *
 * The web copy (lib/habits.ts) and the phone copy (mobile/src/core/habits.ts)
 * are the same file, so both always show the same streak. Change one, copy it
 * over the other: __tests__/habits.test.ts compares them.
 *
 * Days are calendar keys (YYYY-MM-DD) in the user's own time zone.
 */

/** One weekly_rhythm_tasks row. A habit done on five days is five rows sharing a title. */
export type HabitRow = { id: string; title: string; day_of_week: number; created_at?: string | null };
export type HabitLog = { rhythm_task_id: string; completed_at: string };

/** `open` is today, still to do. `off` is a day the habit isn't planned for, or before it existed. */
export type ChainDay = { date: string; state: 'done' | 'missed' | 'open' | 'off' };

export type Habit = {
  /** Stable while the habit exists: rhythm id and title. */
  key: string;
  title: string;
  /** The row to tick today, or null when it isn't planned for today. */
  todayId: string | null;
  doneToday: boolean;
  /** Planned days done in a row. Today only counts once it is done. */
  streak: number;
  best: number;
  /** Planned days missed in a row since it was last done. */
  misses: number;
  /** The last four weeks, oldest first. */
  chain: ChainDay[];
};

/** How far back streaks look. */
export const HISTORY_DAYS = 400;
export const CHAIN_DAYS = 28;
export const WEEK_DAYS = 7;

export function shiftDay(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

const weekday = (dateKey: string) => new Date(`${dateKey}T00:00:00Z`).getUTCDay();

/**
 * Every habit in one rhythm, in the order given. `dayOf` turns a timestamp into
 * a day key in the user's time zone.
 */
export function buildHabits(
  rhythm: { id: string; rows: HabitRow[] },
  logs: HabitLog[],
  todayKey: string,
  dayOf: (iso: string) => string,
): Habit[] {
  const byTitle = new Map<string, HabitRow[]>();
  for (const row of rhythm.rows) byTitle.set(row.title, [...(byTitle.get(row.title) ?? []), row]);
  return Array.from(byTitle, ([title, rows]) => {
    const ids = new Set(rows.map((r) => r.id));
    const done = new Set(logs.filter((l) => ids.has(l.rhythm_task_id)).map((l) => l.completed_at.slice(0, 10)));
    return { key: `${rhythm.id}::${title}`, title, ...follow(rows, logs, done, todayKey, dayOf) };
  });
}

function follow(rows: HabitRow[], logs: HabitLog[], done: Set<string>, todayKey: string, dayOf: (iso: string) => string) {
  // A day only counts as missed if the habit was already planned for it.
  const plannedFrom = new Map<number, string>();
  for (const row of rows) {
    const dates = logs.filter((l) => l.rhythm_task_id === row.id).map((l) => l.completed_at.slice(0, 10));
    // Planned from the day after it was added: a habit added tonight didn't miss this morning.
    // No created_at: added on this phone and not synced yet, so it is new.
    dates.push(shiftDay(row.created_at ? dayOf(row.created_at) : todayKey, 1));
    const from = dates.reduce((a, b) => (a < b ? a : b));
    const known = plannedFrom.get(row.day_of_week);
    if (!known || from < known) plannedFrom.set(row.day_of_week, from);
  }

  const chain: ChainDay[] = [];
  const todayId = rows.find((r) => r.day_of_week === weekday(todayKey))?.id ?? null;
  let streak = 0;
  let best = 0;
  let misses = 0;
  for (let back = HISTORY_DAYS - 1; back >= 0; back--) {
    const date = shiftDay(todayKey, -back);
    const from = plannedFrom.get(weekday(date));
    const planned = from !== undefined && from <= date;
    let state: ChainDay['state'] = 'off';
    if (done.has(date)) {
      state = 'done';
      streak += 1;
      misses = 0;
      best = Math.max(best, streak);
    } else if (back === 0) {
      if (todayId) state = 'open';
    } else if (planned) {
      state = 'missed';
      streak = 0;
      misses += 1;
    }
    if (back < CHAIN_DAYS) chain.push({ date, state });
  }

  return {
    todayId,
    doneToday: done.has(todayKey),
    streak,
    best,
    misses,
    chain,
  };
}

/** Kind words after a miss, only while there is still something to do about it today. */
export function comebackLine(habit: Pick<Habit, 'todayId' | 'doneToday' | 'misses'>): string | null {
  if (!habit.todayId || habit.doneToday || habit.misses === 0) return null;
  return habit.misses === 1 ? 'You missed last time. Do a small one today, so it never becomes two.' : 'Fresh start. Even a small one today counts.';
}

export function streakLabel(streak: number): string | null {
  if (streak === 0) return null;
  return streak === 1 ? 'Chain started' : `${streak} in a row`;
}

/** For screen readers, and as the caption under a chain. */
export function chainSummary(chain: ChainDay[]): string {
  const done = chain.filter((d) => d.state === 'done').length;
  const planned = done + chain.filter((d) => d.state === 'missed').length;
  return planned === 0 ? 'Starts today' : `${done} of ${planned} in the last 4 weeks`;
}

/** Which kind of quote the day calls for. */
export function dayMoment(habits: Pick<Habit, 'todayId' | 'doneToday' | 'misses'>[]): 'slip' | 'win' | 'day' {
  if (habits.some((h) => comebackLine(h) !== null)) return 'slip';
  const due = habits.filter((h) => h.todayId);
  return due.length > 0 && due.every((h) => h.doneToday) ? 'win' : 'day';
}

export type PersonWeek = { id: string; days: { date: string; showedUp: boolean }[]; count: number };

/**
 * Days each person finished a focus session in the last seven, today included.
 * Keeps the order given: this is for cheering people on, not ranking them.
 */
export function teamWeek(
  memberIds: string[],
  sessions: { user_id: string; status: string; started_at: string }[],
  todayKey: string,
  dayOf: (iso: string) => string,
): PersonWeek[] {
  const showed = new Set(sessions.filter((s) => s.status === 'completed').map((s) => `${s.user_id}|${dayOf(s.started_at)}`));
  return memberIds.map((id) => {
    const days = Array.from({ length: WEEK_DAYS }, (_, i) => {
      const date = shiftDay(todayKey, i - WEEK_DAYS + 1);
      return { date, showedUp: showed.has(`${id}|${date}`) };
    });
    return { id, days, count: days.filter((d) => d.showedUp).length };
  });
}
