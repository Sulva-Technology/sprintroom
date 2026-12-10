import { describe, expect, it } from 'vitest'
import { computeFocusTimer } from '@/hooks/use-focus-timer'

/**
 * The full-screen ring rendered "distorted": before the client clock existed
 * (now = 0, i.e. the server render and first paint) elapsed time was hugely
 * negative, so remainingSeconds was ~345 million and the ring's
 * strokeDashoffset was -345190884. A device clock running behind the server
 * caused the same overshoot (e.g. 27:30 on a 25-minute session).
 */

const START = '2026-10-08T10:00:00.000Z'
const startMs = Date.parse(START)

describe('computeFocusTimer', () => {
  it('shows a full, sane clock before the client clock is known', () => {
    const t = computeFocusTimer({ now: 0, startedAt: START, durationMinutes: 25, status: 'active' })
    expect(t.remainingSeconds).toBe(1500)
    expect(t.progressPercent).toBe(0)
    expect(t.formattedTime).toBe('--:--')
  })

  it('never shows more than the session length when the device clock is behind', () => {
    const t = computeFocusTimer({ now: startMs - 150_000, startedAt: START, durationMinutes: 25, status: 'active' })
    expect(t.remainingSeconds).toBe(1500)
    expect(t.formattedTime).toBe('25:00')
  })

  it('counts down normally', () => {
    const t = computeFocusTimer({ now: startMs + 197_000, startedAt: START, durationMinutes: 25, status: 'active' })
    expect(t.elapsedSeconds).toBe(197)
    expect(t.remainingSeconds).toBe(1303)
    expect(t.formattedTime).toBe('21:43')
  })

  it('freezes at the pause moment and subtracts banked pauses', () => {
    const t = computeFocusTimer({
      now: startMs + 900_000,
      startedAt: START,
      durationMinutes: 25,
      status: 'active',
      pausedAt: new Date(startMs + 600_000).toISOString(),
      totalPausedSeconds: 60,
    })
    expect(t.isPaused).toBe(true)
    expect(t.elapsedSeconds).toBe(540)
    expect(t.formattedTime).toBe('16:00')
  })

  it('completes at zero', () => {
    const t = computeFocusTimer({ now: startMs + 1_600_000, startedAt: START, durationMinutes: 25, status: 'active' })
    expect(t.remainingSeconds).toBe(0)
    expect(t.isComplete).toBe(true)
  })
})

describe('computeFocusTimer: a clock stopped by "End early"', () => {
  it('is finished at the recorded time and no longer depends on the wall clock', () => {
    // Stopped after 2 minutes; the device clock says an hour has passed.
    const t = computeFocusTimer({ now: startMs + 3_600_000, startedAt: START, durationMinutes: 25, status: 'active', actualSeconds: 120 })
    expect(t.isComplete).toBe(true)
    expect(t.elapsedSeconds).toBe(120)
    expect(t.remainingSeconds).toBe(1380)
    expect(t.isPaused).toBe(false)
    expect(t.hasOneMinuteWarningPassed).toBe(false)
  })

  it('still reads as stopped before the client clock is known (a reopened page must not flash a running timer)', () => {
    const t = computeFocusTimer({ now: 0, startedAt: START, durationMinutes: 25, status: 'active', actualSeconds: 300 })
    expect(t.isComplete).toBe(true)
    expect(t.elapsedSeconds).toBe(300)
  })

  it('a stop wins over a pause that was in progress', () => {
    const t = computeFocusTimer({ now: startMs + 600_000, startedAt: START, durationMinutes: 25, status: 'active', pausedAt: new Date(startMs + 60_000).toISOString(), actualSeconds: 60 })
    expect(t.isPaused).toBe(false)
    expect(t.isComplete).toBe(true)
  })

  it('never reports more than the session length, even for a bad stored value', () => {
    const t = computeFocusTimer({ now: startMs, startedAt: START, durationMinutes: 25, status: 'active', actualSeconds: 99_999 })
    expect(t.elapsedSeconds).toBe(1500)
    expect(t.remainingSeconds).toBe(0)
  })

  it('zero is a valid stop (ended immediately), distinct from "not stopped"', () => {
    const t = computeFocusTimer({ now: startMs + 500_000, startedAt: START, durationMinutes: 25, status: 'active', actualSeconds: 0 })
    expect(t.isComplete).toBe(true)
    expect(t.elapsedSeconds).toBe(0)
    const running = computeFocusTimer({ now: startMs + 500_000, startedAt: START, durationMinutes: 25, status: 'active', actualSeconds: null })
    expect(running.isComplete).toBe(false)
  })
})

