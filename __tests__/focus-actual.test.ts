import { describe, expect, it } from 'vitest'
import { computeActualSeconds, countsAsPomodoro, isStaleSession, resolveActualSeconds, secondsToMinutes, STALE_SESSION_MS, workedMinutes } from '@/lib/focus/actual'

const start = '2026-12-10T10:00:00.000Z'
const at = (min: number, sec = 0) => new Date(start).getTime() + (min * 60 + sec) * 1000

describe('computeActualSeconds', () => {
  it('is wall time since start', () => expect(computeActualSeconds({ startedAt: start, now: at(2), plannedMinutes: 25 })).toBe(120))
  it('is capped at the planned length (a session left open for hours is not 5 hours of work)', () =>
    expect(computeActualSeconds({ startedAt: start, now: at(300), plannedMinutes: 25 })).toBe(1500))
  it('subtracts banked pauses', () => expect(computeActualSeconds({ startedAt: start, now: at(10), plannedMinutes: 25, totalPausedSeconds: 180 })).toBe(420))
  it('freezes at the start of a pause in progress, ignoring how long it has lasted', () =>
    expect(computeActualSeconds({ startedAt: start, now: at(60), plannedMinutes: 25, pausedAt: new Date(at(5)).toISOString() })).toBe(300))
  it('combines banked pauses with a pause in progress', () =>
    expect(computeActualSeconds({ startedAt: start, now: at(60), plannedMinutes: 25, pausedAt: new Date(at(10)).toISOString(), totalPausedSeconds: 120 })).toBe(480))
  it('never goes negative (clock skew, over-banked pause) or NaN', () => {
    expect(computeActualSeconds({ startedAt: start, now: at(-1), plannedMinutes: 25 })).toBe(0)
    expect(computeActualSeconds({ startedAt: start, now: at(1), plannedMinutes: 25, totalPausedSeconds: 9999 })).toBe(0)
    expect(computeActualSeconds({ startedAt: 'garbage', now: at(1), plannedMinutes: 25 })).toBe(0)
  })
})

describe('resolveActualSeconds: a client hint may lower the time, never raise it', () => {
  it('uses the server value without a hint', () => expect(resolveActualSeconds(600, null)).toBe(600))
  it('accepts a lower hint (stopped early, wrote the note later)', () => expect(resolveActualSeconds(600, 120)).toBe(120))
  it('ignores a higher hint', () => expect(resolveActualSeconds(120, 99999)).toBe(120))
  it('ignores junk', () => {
    expect(resolveActualSeconds(300, Number.NaN)).toBe(300)
    expect(resolveActualSeconds(300, -50)).toBe(0)
  })
})

describe('workedMinutes (what totals use)', () => {
  it('an early-ended 2-minute session is 2 minutes, not the planned 25', () =>
    expect(workedMinutes({ status: 'completed', duration_minutes: 25, actual_seconds: 120 })).toBe(2))
  it('older rows without a measurement fall back to the planned length', () => {
    expect(workedMinutes({ status: 'completed', duration_minutes: 25, actual_seconds: null })).toBe(25)
    expect(workedMinutes({ status: 'completed', duration_minutes: 25 })).toBe(25)
  })
  it('zero measured seconds is zero, not "unknown"', () => expect(workedMinutes({ status: 'completed', duration_minutes: 25, actual_seconds: 0 })).toBe(0))
  it('only completed sessions count', () => {
    for (const status of ['active', 'abandoned', 'cancelled', 'pending']) expect(workedMinutes({ status, duration_minutes: 25, actual_seconds: 900 })).toBe(0)
  })
  it('rounds to the nearest minute', () => {
    expect(secondsToMinutes(89)).toBe(1)
    expect(secondsToMinutes(90)).toBe(2)
  })
})

describe('countsAsPomodoro', () => {
  it.each([[0, false], [299, false], [749, false], [750, true], [1500, true]])('%i of 1500s -> %s', (sec, expected) => expect(countsAsPomodoro(sec, 25)).toBe(expected))
  it('scales with the planned length', () => {
    expect(countsAsPomodoro(300, 10)).toBe(true)
    expect(countsAsPomodoro(299, 10)).toBe(false)
  })
  it('legacy rows (no measurement) still count', () => expect(countsAsPomodoro(null, 25)).toBe(true))
})

describe('isStaleSession', () => {
  it('a session closed overnight (8h) is still recoverable; one left over a day is stale', () => {
    expect(isStaleSession(start, at(8 * 60))).toBe(false)
    expect(isStaleSession(start, new Date(start).getTime() + STALE_SESSION_MS)).toBe(true)
  })
})
