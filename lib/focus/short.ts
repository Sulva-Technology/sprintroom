/** The smallest start: one tap, two minutes. */
export const TWO_MINUTES = 2
/** What "keep going" turns it into, counting the minutes already done. */
export const KEEP_GOING_MINUTES = 25
/** Too short for "almost done" warnings: they would interrupt more than they help. */
export const isShortSession = (durationMinutes: number) => durationMinutes <= 5

/** Seconds since time ran out. Banked as a pause on "keep going", so time away never counts as focus. */
export function overrunSeconds(s: { startedAt: string; durationMinutes: number; totalPausedSeconds: number }, now: number): number {
  return Math.max(0, Math.round((now - new Date(s.startedAt).getTime()) / 1000 - s.durationMinutes * 60 - s.totalPausedSeconds))
}

/** Minutes really spent: the planned length, or less when the session was finished early. */
export function focusedMinutes(s: {
  duration_minutes: number | null
  started_at?: string | null
  ended_at?: string | null
  total_paused_seconds?: number | null
}): number {
  const planned = s.duration_minutes ?? 0
  if (!s.started_at || !s.ended_at) return planned
  const spent = (Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60_000 - (s.total_paused_seconds ?? 0) / 60
  return Math.min(planned, Math.max(1, Math.round(spent)))
}
