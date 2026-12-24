import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHAIN_DAYS, chainSummary, comebackLine, dayMoment, shiftDay, streakLabel, teamWeek, type HabitLog, type HabitRow } from '@/lib/habits'
import { diffRhythmTasks, habitsFrom } from '@/lib/weekly-rhythm'
import { focusedMinutes, isShortSession, overrunSeconds } from '@/lib/focus/short'
import { computeFocusTimer } from '@/hooks/use-focus-timer'
import { timeTotals } from '@/lib/tasks/time'
import { QUOTES, quoteFor, type QuoteMoment } from '@/lib/quotes'

const TODAY = '2026-12-24' // a Thursday
const OLD = '2026-01-01T09:00:00Z'
/** "Write" on the given weekdays; the row id is the weekday. */
const rows = (days: number[], created_at: string | null = OLD): HabitRow[] =>
  days.map((d) => ({ id: `d${d}`, title: 'Write', day_of_week: d, created_at }))
const ticked = (...dates: string[]): HabitLog[] =>
  dates.map((completed_at) => ({ rhythm_task_id: `d${new Date(`${completed_at}T00:00:00Z`).getUTCDay()}`, completed_at }))
const habit = (r: HabitRow[], logs: HabitLog[], zone = 'UTC') => habitsFrom([{ id: 'r', weekly_rhythm_tasks: r }], logs, TODAY, zone)[0]
const daily = [0, 1, 2, 3, 4, 5, 6]

describe('streaks', () => {
  it('grows with each planned day and does not break before today is over', () => {
    const logs = ticked('2026-12-21', '2026-12-22', '2026-12-23')
    expect(habit(rows(daily), logs)).toMatchObject({ streak: 3, doneToday: false, misses: 0, todayId: 'd4' })
    expect(habit(rows(daily), [...logs, ...ticked(TODAY)])).toMatchObject({ streak: 4, best: 4, doneToday: true })
  })

  it('skips days the habit is not planned for', () => {
    // Mondays, Wednesdays and Fridays only.
    const h = habit(rows([1, 3, 5]), ticked('2026-12-18', '2026-12-21', '2026-12-23'))
    expect(h).toMatchObject({ streak: 3, todayId: null, misses: 0 })
    expect(h.chain.at(-1)).toEqual({ date: TODAY, state: 'off' })
  })

  it('remembers the best streak after a miss', () => {
    const h = habit(rows(daily), ticked('2026-12-18', '2026-12-19', '2026-12-20', '2026-12-22'))
    expect(h).toMatchObject({ streak: 0, best: 3, misses: 1 })
  })

  it('never counts days before the habit existed as missed', () => {
    const h = habit(rows(daily, '2026-12-22T22:00:00Z'), [])
    expect(h.misses).toBe(1)
    expect(h.chain.filter((d) => d.state === 'off')).toHaveLength(CHAIN_DAYS - 2)
    // Created on this phone a moment ago, not synced yet.
    expect(habit(rows(daily, null), [])).toMatchObject({ misses: 0, streak: 0, todayId: 'd4' })
  })

  it('starts the habit on the day it was in the user\'s own time zone', () => {
    // 23:30 UTC on the 22nd is already the 23rd in Lagos.
    expect(habit(rows(daily, '2026-12-22T23:30:00Z'), [], 'Africa/Lagos').misses).toBe(0)
    expect(habit(rows(daily, '2026-12-22T23:30:00Z'), [], 'UTC').misses).toBe(1)
  })

  it('keeps two habits in one rhythm apart', () => {
    const other: HabitRow = { id: 'x', title: 'Read', day_of_week: 4, created_at: OLD }
    const list = habitsFrom([{ id: 'r', weekly_rhythm_tasks: [...rows(daily), other] }], ticked(TODAY), TODAY, 'UTC')
    expect(list.map((h) => [h.title, h.doneToday])).toEqual([['Write', true], ['Read', false]])
  })

  it('shows the last four weeks, oldest first', () => {
    const { chain } = habit(rows(daily), ticked('2026-12-23'))
    expect(chain).toHaveLength(28)
    expect(chain[0].date).toBe('2026-11-27')
    expect(chain.slice(-2).map((d) => d.state)).toEqual(['done', 'open'])
    expect(chainSummary(chain)).toBe('1 of 27 in the last 4 weeks')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('never miss twice', () => {
  const due = { todayId: 'd4', doneToday: false, misses: 0 }
  it('speaks up only when a miss can still be answered today', () => {
    expect(comebackLine({ ...due, misses: 1 })).toMatch(/never becomes two/)
    expect(comebackLine({ ...due, misses: 5 })).toMatch(/Fresh start/)
    for (const quiet of [due, { ...due, misses: 1, doneToday: true }, { ...due, misses: 1, todayId: null }]) expect(comebackLine(quiet)).toBeNull()
  })

  it('picks the quote the day calls for', () => {
    expect(dayMoment([])).toBe('day')
    expect(dayMoment([due])).toBe('day')
    expect(dayMoment([{ ...due, doneToday: true }, { ...due, misses: 1 }])).toBe('slip')
    expect(dayMoment([{ ...due, doneToday: true }, { ...due, todayId: null }])).toBe('win')
    expect([0, 1, 12].map(streakLabel)).toEqual([null, 'Chain started', '12 in a row'])
  })
})

describe('editing habits', () => {
  const stored = [1, 2].map((d) => ({ id: `a${d}`, title: 'Run', day_of_week: d, reminder_time: null }))
  const want = (title: string, day_of_week: number, was?: string) => ({ title, day_of_week, reminder_time: null, was })

  it('gives a new habit fresh rows when it takes the old name of a renamed one', () => {
    const { rename, insert, remove } = diffRhythmTasks(stored, [want('Run', 1), want('Walk', 1, 'Run'), want('Walk', 2, 'Run')])
    expect(rename).toEqual([{ id: 'a1', title: 'Walk' }, { id: 'a2', title: 'Walk' }])
    expect(insert.map((t) => t.title)).toEqual(['Run'])
    expect(remove).toEqual([])
  })

  it('still finds the habit when the old name it was given is out of date', () => {
    expect(diffRhythmTasks(stored, [want('Run', 1, 'Jog'), want('Run', 2, 'Jog')])).toEqual({ rename: [], insert: [], remove: [], remind: [] })
  })
})

describe('a two-minute start', () => {
  const startedAt = '2026-12-24T09:00:00Z'
  const at = (minutes: number) => Date.parse(startedAt) + minutes * 60_000

  it('has no "one minute left" warning, unlike a full session', () => {
    const left = (durationMinutes: number) =>
      computeFocusTimer({ now: at(durationMinutes - 0.5), startedAt, durationMinutes, status: 'active' }).hasOneMinuteWarningPassed
    expect([left(2), left(25)]).toEqual([false, true])
    expect([2, 15].map(isShortSession)).toEqual([true, false])
  })

  it('keeps going with 23 minutes left, however long the pause before tapping', () => {
    for (const tappedAt of [2, 32]) {
      const totalPausedSeconds = overrunSeconds({ startedAt, durationMinutes: 2, totalPausedSeconds: 0 }, at(tappedAt))
      const timer = computeFocusTimer({ now: at(tappedAt), startedAt, durationMinutes: 25, status: 'active', totalPausedSeconds })
      expect(timer).toMatchObject({ formattedTime: '23:00', isComplete: false })
    }
  })
})

it('counts the minutes really spent, not the minutes planned', () => {
  const started_at = '2026-12-24T09:00:00Z'
  const spent = (ended_at: string | null, total_paused_seconds = 0) => focusedMinutes({ duration_minutes: 25, started_at, ended_at, total_paused_seconds })
  expect(spent('2026-12-24T09:04:00Z')).toBe(4)
  expect(spent('2026-12-24T09:14:00Z', 600)).toBe(4)
  expect(spent('2026-12-24T11:00:00Z')).toBe(25)
  expect(spent(null)).toBe(25)
  expect(timeTotals([], [{ status: 'completed', duration_minutes: 25, started_at, ended_at: '2026-12-24T09:04:00Z' }], null).focusMinutes).toBe(4)
})

it('shows which days each person finished a focus session, in their own order', () => {
  const s = (user_id: string, started_at: string, status = 'completed') => ({ user_id, started_at, status })
  const week = teamWeek(
    ['b', 'a'],
    [s('a', '2026-12-24T08:00:00Z'), s('a', '2026-12-24T09:00:00Z'), s('a', '2026-12-18T09:00:00Z'), s('b', '2026-12-24T08:00:00Z', 'cancelled'), s('a', '2026-12-17T09:00:00Z')],
    TODAY,
    (iso) => iso.slice(0, 10),
  )
  expect(week.map((p) => [p.id, p.count])).toEqual([['b', 0], ['a', 2]])
  expect(week[1].days.map((d) => d.showedUp)).toEqual([true, false, false, false, false, false, true])
})

it('shows one quote all day and a different one tomorrow', () => {
  for (const moment of Object.keys(QUOTES) as QuoteMoment[]) {
    expect(quoteFor(moment, TODAY)).toBe(quoteFor(moment, TODAY))
    expect(quoteFor(moment, TODAY)).not.toBe(quoteFor(moment, '2026-12-25'))
  }
})

it.each(['habits', 'quotes'])('%s.ts is the same file on the phone, so both apps agree', (name) => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  expect(read(`mobile/src/core/${name}.ts`)).toBe(read(`lib/${name}.ts`))
})
