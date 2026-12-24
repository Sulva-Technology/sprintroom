import { focusedMinutes } from '@/lib/focus/short'

/** Time tracking: parsing what people type, formatting minutes, and rolling logged time up against an estimate. */

export const MAX_ENTRY_MINUTES = 24 * 60
export const POMODORO_MINUTES = 25

/**
 * Parse a human duration into whole minutes, or null if it is not one.
 *   "90" -> 90 (bare number = minutes)   "1h" "1h30m" "1h 30m" "45m"
 *   "1:30" -> 90                          "1.5h" -> 90
 * Zero, negatives, and anything over 24h are rejected rather than clamped: silently
 * changing what someone typed corrupts their timesheet.
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, '')
  if (!s) return null

  let minutes: number | null = null

  let m: RegExpExecArray | null
  if ((m = /^(\d+):([0-5]?\d)$/.exec(s))) {
    minutes = Number(m[1]) * 60 + Number(m[2])
  } else if ((m = /^(\d+(?:\.\d+)?)h$/.exec(s))) {
    minutes = Math.round(Number(m[1]) * 60)
  } else if ((m = /^(?:(\d+)h)?(?:(\d+)m?)?$/.exec(s)) && (m[1] !== undefined || m[2] !== undefined)) {
    // "1h30m", "1h30", "45m", "45". A trailing bare number after "h" is minutes.
    minutes = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)
  }

  if (minutes === null || !Number.isFinite(minutes)) return null
  if (minutes < 1 || minutes > MAX_ENTRY_MINUTES) return null
  return minutes
}

/** 0 -> "0m", 45 -> "45m", 60 -> "1h", 90 -> "1h 30m". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

export type TimeEntry = { id: string; user_id: string; minutes: number; entry_date: string; note: string | null; created_at: string }
export type FocusSessionLite = { status: string; duration_minutes: number | null; started_at?: string | null; ended_at?: string | null; total_paused_seconds?: number | null }

export type TimeTotals = {
  manualMinutes: number
  focusMinutes: number
  totalMinutes: number
  estimateMinutes: number
  /** 'none' = no estimate to compare to. */
  state: 'none' | 'under' | 'over'
  /** Percent of the estimate used, capped at 100 for display; null with no estimate. */
  percent: number | null
  /** Minutes over (positive) or still left (negative-free: use remainingMinutes). */
  overMinutes: number
  remainingMinutes: number
}

/**
 * Manual entries and focus sessions are separate sources and are added, never merged:
 * a focus session is time the app measured, a manual entry is time the person says
 * they spent elsewhere. Only COMPLETED focus sessions count - active, abandoned,
 * cancelled and pending ones were not finished work.
 */
export function timeTotals(entries: Pick<TimeEntry, 'minutes'>[], sessions: FocusSessionLite[], estimatePomodoros: number | null | undefined): TimeTotals {
  const manualMinutes = entries.reduce((sum, e) => sum + (Number.isFinite(e.minutes) ? e.minutes : 0), 0)
  const focusMinutes = sessions.reduce((sum, s) => sum + (s.status === 'completed' ? focusedMinutes(s) : 0), 0)
  const totalMinutes = manualMinutes + focusMinutes
  const estimateMinutes = Math.max(0, estimatePomodoros ?? 0) * POMODORO_MINUTES

  if (estimateMinutes === 0) {
    return { manualMinutes, focusMinutes, totalMinutes, estimateMinutes, state: 'none', percent: null, overMinutes: 0, remainingMinutes: 0 }
  }
  const over = totalMinutes > estimateMinutes
  return {
    manualMinutes,
    focusMinutes,
    totalMinutes,
    estimateMinutes,
    state: over ? 'over' : 'under',
    percent: Math.min(100, Math.round((totalMinutes / estimateMinutes) * 100)),
    overMinutes: over ? totalMinutes - estimateMinutes : 0,
    remainingMinutes: over ? 0 : estimateMinutes - totalMinutes,
  }
}

/** Manual minutes per person, largest first, for the "who logged what" summary. */
export function minutesByUser(entries: Pick<TimeEntry, 'user_id' | 'minutes'>[]): { userId: string; minutes: number }[] {
  const byUser = new Map<string, number>()
  for (const e of entries) byUser.set(e.user_id, (byUser.get(e.user_id) ?? 0) + e.minutes)
  return Array.from(byUser, ([userId, minutes]) => ({ userId, minutes })).sort((a, b) => b.minutes - a.minutes || a.userId.localeCompare(b.userId))
}

/**
 * Mirrors the DELETE policy on time_entries so the UI never offers a button RLS will refuse:
 * owners/admins may remove anyone's entry; an editor (member) only their own; a viewer - even
 * one who authored an entry before being demoted - none. RLS remains the real gate.
 */
export function canRemoveEntry(entry: Pick<TimeEntry, 'user_id'>, currentUserId: string | null, role: string | null): boolean {
  if (role === 'owner' || role === 'admin') return true
  return role === 'member' && currentUserId !== null && entry.user_id === currentUserId
}
