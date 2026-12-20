/**
 * Focus timer maths. Mirrors `computeFocusTimer` in the web app
 * (hooks/use-focus-timer.ts) so a session shows the same time on both, and adds
 * `endsAtMs`, which the phone needs to schedule the "time's up" alarm with the
 * OS: iOS suspends JavaScript in the background, so the alarm must be a
 * scheduled local notification, not a JS timer.
 */

export type FocusSessionStatus = 'active' | 'completed' | 'abandoned' | 'cancelled' | string;

export type FocusTimerInput = {
  now: number;
  startedAt: string | Date | null;
  durationMinutes: number;
  status: FocusSessionStatus;
  /** ISO timestamp of the current pause, or null when running. */
  pausedAt?: string | Date | null;
  /** Paused seconds already banked from earlier pauses. */
  totalPausedSeconds?: number | null;
};

export type FocusTimer = {
  remainingSeconds: number;
  elapsedSeconds: number;
  progress: number; // 0..1
  isComplete: boolean;
  isPaused: boolean;
  formattedTime: string;
  /** Epoch ms when a running session hits zero; null when paused or not active. */
  endsAtMs: number | null;
};

export function computeFocusTimer({
  now,
  startedAt,
  durationMinutes,
  status,
  pausedAt = null,
  totalPausedSeconds = 0,
}: FocusTimerInput): FocusTimer {
  const durationSeconds = Math.max(0, durationMinutes) * 60;
  const isPaused = Boolean(pausedAt) && status === 'active';
  const banked = totalPausedSeconds || 0;

  let elapsedSeconds = 0;
  let remainingSeconds = durationSeconds;
  let isComplete = false;
  let endsAtMs: number | null = null;

  if (startedAt && status === 'active' && now > 0) {
    const startMs = new Date(startedAt).getTime();
    // Freeze the clock at the moment the pause started.
    const effectiveNow = isPaused ? new Date(pausedAt as string | Date).getTime() : now;
    const rawElapsed = Math.floor((effectiveNow - startMs - banked * 1000) / 1000);
    elapsedSeconds = Math.min(durationSeconds, Math.max(0, rawElapsed));
    remainingSeconds = durationSeconds - elapsedSeconds;
    isComplete = !isPaused && remainingSeconds <= 0;
    if (!isPaused) {
      endsAtMs = startMs + (durationSeconds + banked) * 1000;
    }
  } else if (startedAt && status === 'completed') {
    elapsedSeconds = durationSeconds;
    remainingSeconds = 0;
    isComplete = true;
  }

  const m = Math.floor(remainingSeconds / 60);
  const s = remainingSeconds % 60;

  return {
    remainingSeconds,
    elapsedSeconds,
    progress: durationSeconds > 0 ? elapsedSeconds / durationSeconds : 0,
    isComplete,
    isPaused,
    formattedTime: now > 0 ? `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : '--:--',
    endsAtMs,
  };
}

/** Seconds banked when a pause that began at `pausedAt` is resumed at `now`. */
export function pausedSecondsToBank(pausedAt: string, now: number): number {
  return Math.max(0, Math.round((now - new Date(pausedAt).getTime()) / 1000));
}

/**
 * The alarms to schedule for a running session: a one-minute warning (only if
 * more than a minute is left) and the end. Times already in the past are
 * dropped, so re-scheduling after a resume never fires a stale alarm.
 */
export function focusAlarms(endsAtMs: number | null, now: number): { kind: 'warning' | 'end'; atMs: number }[] {
  if (endsAtMs === null) return [];
  const alarms: { kind: 'warning' | 'end'; atMs: number }[] = [];
  const warningAt = endsAtMs - 60_000;
  if (warningAt > now) alarms.push({ kind: 'warning', atMs: warningAt });
  if (endsAtMs > now) alarms.push({ kind: 'end', atMs: endsAtMs });
  return alarms;
}

export const FOCUS_DURATIONS = [15, 25, 45, 60] as const;
