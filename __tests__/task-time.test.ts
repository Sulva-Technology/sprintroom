import { describe, expect, it } from 'vitest'
import { canRemoveEntry, formatDuration, minutesByUser, parseDuration, timeTotals } from '@/lib/tasks/time'

describe('parseDuration', () => {
  it.each([
    ['90', 90], ['45', 45], ['45m', 45], ['1h', 60], ['2h', 120], ['1h30m', 90], ['1h 30m', 90], ['1h30', 90],
    ['1:30', 90], ['0:45', 45], ['1.5h', 90], ['0.25h', 15], ['  1H  15M ', 75], ['24h', 1440], ['1440', 1440],
  ])('%s -> %i minutes', (input, minutes) => expect(parseDuration(input)).toBe(minutes))

  it.each(['', '   ', '0', '0m', '0h', '-5', 'abc', '1h abc', '25h', '1441', '1:75', 'h', 'm', '1..5h', '1h30mm'])(
    'rejects %j (never clamps what the person typed)', (input) => expect(parseDuration(input)).toBeNull())
})

describe('formatDuration', () => {
  it.each([[0, '0m'], [1, '1m'], [45, '45m'], [60, '1h'], [90, '1h 30m'], [125, '2h 5m'], [-5, '0m'], [29.6, '30m']])(
    '%d -> %s', (minutes, text) => expect(formatDuration(minutes)).toBe(text))

  it('round-trips with parseDuration for every whole minute in a day', () => {
    for (let m = 1; m <= 1440; m++) expect(parseDuration(formatDuration(m).replace(/\s/g, ''))).toBe(m)
  })
})

describe('timeTotals', () => {
  it('adds manual entries to COMPLETED focus sessions only', () => {
    const t = timeTotals(
      [{ minutes: 30 }, { minutes: 15 }],
      [{ status: 'completed', duration_minutes: 25 }, { status: 'abandoned', duration_minutes: 25 }, { status: 'active', duration_minutes: 25 }, { status: 'cancelled', duration_minutes: 25 }, { status: 'pending', duration_minutes: 25 }],
      0,
    )
    expect(t).toMatchObject({ manualMinutes: 45, focusMinutes: 25, totalMinutes: 70, state: 'none', percent: null })
  })

  it('counts the minutes actually worked, not the planned length, when a session ended early', () => {
    const t = timeTotals([], [{ status: 'completed', duration_minutes: 25, actual_seconds: 120 }, { status: 'completed', duration_minutes: 25, actual_seconds: null }], 0)
    expect(t.focusMinutes).toBe(2 + 25) // the measured one is 2m; an older unmeasured row falls back to its planned 25m
  })

  it('tolerates a null duration on a session', () => {
    expect(timeTotals([], [{ status: 'completed', duration_minutes: null }], 1).focusMinutes).toBe(0)
  })

  it('compares against an estimate of pomodoros x 25 minutes', () => {
    const t = timeTotals([{ minutes: 30 }], [], 4) // estimate 100m
    expect(t).toMatchObject({ estimateMinutes: 100, state: 'under', percent: 30, remainingMinutes: 70, overMinutes: 0 })
  })

  it('reports overrun, caps the display percent at 100, and states the overrun', () => {
    const t = timeTotals([{ minutes: 150 }], [], 4)
    expect(t).toMatchObject({ state: 'over', percent: 100, overMinutes: 50, remainingMinutes: 0 })
  })

  it('exactly on the estimate is not "over"', () => {
    expect(timeTotals([{ minutes: 100 }], [], 4)).toMatchObject({ state: 'under', percent: 100, remainingMinutes: 0 })
  })

  it('treats a missing or negative estimate as no estimate', () => {
    expect(timeTotals([{ minutes: 10 }], [], undefined).state).toBe('none')
    expect(timeTotals([{ minutes: 10 }], [], -3).state).toBe('none')
  })
})

describe('minutesByUser / canRemoveEntry', () => {
  it('groups per person, largest first, stable on ties', () => {
    expect(minutesByUser([{ user_id: 'b', minutes: 10 }, { user_id: 'a', minutes: 10 }, { user_id: 'c', minutes: 90 }, { user_id: 'a', minutes: 5 }]))
      .toEqual([{ userId: 'c', minutes: 90 }, { userId: 'a', minutes: 15 }, { userId: 'b', minutes: 10 }])
  })
  it('mirrors the delete policy: admins any, members only their own, viewers none (even their own)', () => {
    expect(canRemoveEntry({ user_id: 'me' }, 'me', 'member')).toBe(true)
    expect(canRemoveEntry({ user_id: 'other' }, 'me', 'member')).toBe(false)
    expect(canRemoveEntry({ user_id: 'other' }, 'me', 'admin')).toBe(true)
    expect(canRemoveEntry({ user_id: 'other' }, 'me', 'owner')).toBe(true)
    expect(canRemoveEntry({ user_id: 'me' }, 'me', 'viewer')).toBe(false)
    expect(canRemoveEntry({ user_id: 'me' }, 'me', null)).toBe(false)
    expect(canRemoveEntry({ user_id: 'me' }, null, 'member')).toBe(false)
  })
})
