/** Cycle maths, mirroring lib/cycles/cycle.ts on the web. */
import { addDaysToKey } from './dates';

export type Cycle = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  completed_at: string | null;
  completed_count: number | null;
  carried_over_count: number | null;
};

const IN_PROGRESS = new Set(['doing', 'review', 'blocked']);

export function newCycleDates(todayKey: string, weeks: 1 | 2) {
  return { starts_on: todayKey, ends_on: addDaysToKey(todayKey, weeks * 7 - 1) };
}

/** Days left including today; 0 once the cycle has ended. */
export function cycleDaysLeft(cycle: { ends_on: string }, todayKey: string): number {
  const dayMs = 24 * 60 * 60 * 1000;
  const between = Math.round((Date.parse(`${cycle.ends_on}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / dayMs);
  return Math.max(0, between + 1);
}

export function cycleProgress(tasks: { status: string }[]) {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const inProgress = tasks.filter((t) => IN_PROGRESS.has(t.status)).length;
  return {
    total,
    done,
    inProgress,
    notStarted: total - done - inProgress,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
  };
}

/** Matches the name the web and the SQL rollover give a cycle. */
export function cycleName(startsOn: string): string {
  const label = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${startsOn}T00:00:00Z`),
  );
  return `Cycle · ${label}`;
}
