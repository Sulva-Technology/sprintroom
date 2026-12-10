/**
 * How much of a focus session was really worked. A session is planned for N minutes, but people pause,
 * and "End early" is a normal way to finish - so the planned length is not the time spent.
 */

/** A session left running this long is abandoned. Long enough that closing the laptop overnight still lets you log it. */
export const STALE_SESSION_MS = 24 * 60 * 60 * 1000

/** A session counts as a pomodoro only if at least this share of its planned time was worked. */
export const POMODORO_MIN_FRACTION = 0.5

export type ClockInputs = {
  startedAt: string | Date
  now: number
  plannedMinutes: number
  /** ISO time the current pause began, or null when running. */
  pausedAt?: string | Date | null
  /** Seconds already banked from earlier pauses. */
  totalPausedSeconds?: number | null
}

/** Seconds actually worked: wall time since start, minus pauses (a pause in progress freezes the clock), capped at the plan. */
export function computeActualSeconds({ startedAt, now, plannedMinutes, pausedAt = null, totalPausedSeconds = 0 }: ClockInputs): number {
  const start = new Date(startedAt).getTime()
  const end = pausedAt ? new Date(pausedAt).getTime() : now
  const raw = Math.floor((end - start - (totalPausedSeconds ?? 0) * 1000) / 1000)
  const planned = Math.max(0, Math.round(plannedMinutes * 60))
  if (!Number.isFinite(raw)) return 0
  return Math.min(planned, Math.max(0, raw))
}

/**
 * The client knows the moment "End early" was pressed; the server knows the clock. A hint may LOWER the recorded
 * time (you stopped at 2 minutes and wrote the note ten minutes later) but never raise it past what the server
 * can see, so it cannot be used to claim time that was not worked.
 */
export function resolveActualSeconds(serverSeconds: number, hint: number | null | undefined): number {
  if (hint === null || hint === undefined || !Number.isFinite(hint)) return serverSeconds
  return Math.min(serverSeconds, Math.max(0, Math.floor(hint)))
}

/** Whole minutes for display and rollups. */
export function secondsToMinutes(seconds: number): number {
  return Math.round(Math.max(0, seconds) / 60)
}

/** Minutes a session contributes to totals: what was worked if known, else the planned length (older rows). */
export function workedMinutes(session: { status: string; duration_minutes: number | null; actual_seconds?: number | null }): number {
  if (session.status !== 'completed') return 0
  if (session.actual_seconds !== null && session.actual_seconds !== undefined) return secondsToMinutes(session.actual_seconds)
  return session.duration_minutes ?? 0
}

export function countsAsPomodoro(actualSeconds: number | null | undefined, plannedMinutes: number): boolean {
  if (actualSeconds === null || actualSeconds === undefined) return true // legacy row: no measurement, keep prior behaviour
  return actualSeconds >= plannedMinutes * 60 * POMODORO_MIN_FRACTION
}

export function isStaleSession(startedAt: string | Date, now: number): boolean {
  return now - new Date(startedAt).getTime() >= STALE_SESSION_MS
}
