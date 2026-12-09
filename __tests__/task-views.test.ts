import { describe, expect, it } from 'vitest'
import {
  buildMonthGrid,
  csvCell,
  formatDueKey,
  groupByStatus,
  isOverdue,
  nextSort,
  parseView,
  shiftMonth,
  sortTasks,
  tasksToCsv,
  type ViewTask,
} from '@/lib/tasks/views'

const t = (over: Partial<ViewTask> & { id: string }): ViewTask => ({ title: over.id, status: 'backlog', ...over })

describe('parseView', () => {
  it('accepts the known views', () => {
    for (const v of ['board', 'list', 'table', 'calendar']) expect(parseView(v)).toBe(v)
  })
  it('falls back to board for anything else', () => {
    expect(parseView(undefined)).toBe('board')
    expect(parseView('gantt')).toBe('board')
    expect(parseView(['list'])).toBe('board')
  })
})

describe('sortTasks', () => {
  it('sorts priority by urgency, not alphabetically', () => {
    const tasks = [t({ id: 'a', priority: 'low' }), t({ id: 'b', priority: 'urgent' }), t({ id: 'c', priority: 'medium' }), t({ id: 'd', priority: 'high' })]
    expect(sortTasks(tasks, { key: 'priority', dir: 'desc' }).map((x) => x.id)).toEqual(['b', 'd', 'c', 'a'])
    expect(sortTasks(tasks, { key: 'priority', dir: 'asc' }).map((x) => x.id)).toEqual(['a', 'c', 'd', 'b'])
  })

  it('treats a missing priority as medium', () => {
    const tasks = [t({ id: 'a', priority: null }), t({ id: 'b', priority: 'low' }), t({ id: 'c', priority: 'high' })]
    expect(sortTasks(tasks, { key: 'priority', dir: 'asc' }).map((x) => x.id)).toEqual(['b', 'a', 'c'])
  })

  it('keeps tasks with no due date last in BOTH directions', () => {
    const tasks = [t({ id: 'none' }), t({ id: 'late', deadline: '2026-12-20T10:00:00Z' }), t({ id: 'soon', deadline: '2026-12-10T10:00:00Z' })]
    expect(sortTasks(tasks, { key: 'deadline', dir: 'asc' }).map((x) => x.id)).toEqual(['soon', 'late', 'none'])
    expect(sortTasks(tasks, { key: 'deadline', dir: 'desc' }).map((x) => x.id)).toEqual(['late', 'soon', 'none'])
  })

  it('keeps unassigned tasks last in both directions', () => {
    const tasks = [t({ id: 'u' }), t({ id: 'z', owner: { full_name: 'Zed' } }), t({ id: 'a', owner: { full_name: 'Amy' } })]
    expect(sortTasks(tasks, { key: 'owner', dir: 'asc' }).map((x) => x.id)).toEqual(['a', 'z', 'u'])
    expect(sortTasks(tasks, { key: 'owner', dir: 'desc' }).map((x) => x.id)).toEqual(['z', 'a', 'u'])
  })

  it('sorts status in workflow order', () => {
    const tasks = [t({ id: 'd', status: 'done' }), t({ id: 'b', status: 'backlog' }), t({ id: 'x', status: 'doing' })]
    expect(sortTasks(tasks, { key: 'status', dir: 'asc' }).map((x) => x.id)).toEqual(['b', 'x', 'd'])
  })

  it('is stable for equal keys and does not mutate its input', () => {
    const tasks = [t({ id: '1', priority: 'high' }), t({ id: '2', priority: 'high' }), t({ id: '3', priority: 'high' })]
    const copy = [...tasks]
    expect(sortTasks(tasks, { key: 'priority', dir: 'desc' }).map((x) => x.id)).toEqual(['1', '2', '3'])
    expect(tasks).toEqual(copy)
  })

  it('sorts titles naturally and case-insensitively', () => {
    const tasks = [t({ id: 'x', title: 'task 10' }), t({ id: 'y', title: 'Task 2' }), t({ id: 'z', title: 'apple' })]
    expect(sortTasks(tasks, { key: 'title', dir: 'asc' }).map((x) => x.title)).toEqual(['apple', 'Task 2', 'task 10'])
  })
})

describe('nextSort', () => {
  it('starts ascending on a new column and flips on the active one', () => {
    expect(nextSort(null, 'title')).toEqual({ key: 'title', dir: 'asc' })
    expect(nextSort({ key: 'title', dir: 'asc' }, 'title')).toEqual({ key: 'title', dir: 'desc' })
    expect(nextSort({ key: 'title', dir: 'desc' }, 'title')).toEqual({ key: 'title', dir: 'asc' })
    expect(nextSort({ key: 'title', dir: 'desc' }, 'priority')).toEqual({ key: 'priority', dir: 'asc' })
  })
})

describe('groupByStatus', () => {
  it('returns every workflow status in order, including empty ones', () => {
    const groups = groupByStatus([t({ id: 'a', status: 'done' }), t({ id: 'b', status: 'backlog' })])
    expect(groups.map((g) => g.status)).toEqual(['backlog', 'today', 'doing', 'blocked', 'review', 'done'])
    expect(groups.find((g) => g.status === 'backlog')!.tasks.map((x) => x.id)).toEqual(['b'])
    expect(groups.find((g) => g.status === 'today')!.tasks).toEqual([])
  })

  it('does not drop a task whose status is unknown', () => {
    const groups = groupByStatus([t({ id: 'a', status: 'archived' })])
    expect(groups.flatMap((g) => g.tasks).map((x) => x.id)).toEqual(['a'])
  })
})

describe('shiftMonth', () => {
  it('crosses year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-03', 12)).toBe('2027-03')
  })
})

describe('buildMonthGrid', () => {
  it('builds Monday-first full weeks covering the month', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    const { weeks } = buildMonthGrid('2026-12', [])
    expect(weeks[0][0].key).toBe('2026-11-30') // Monday before the 1st
    expect(weeks[0][1].key).toBe('2026-12-01')
    expect(weeks[0][0].inMonth).toBe(false)
    expect(weeks.every((w) => w.length === 7)).toBe(true)
    const lastWeek = weeks[weeks.length - 1]
    expect(lastWeek.some((d) => d.key === '2026-12-31' && d.inMonth)).toBe(true)
    expect(weeks).toHaveLength(5)
  })

  it('handles a month that starts on Monday and ends on Sunday (exactly 4 weeks)', () => {
    // February 2027: Mon 1st → Sun 28th.
    const { weeks } = buildMonthGrid('2027-02', [])
    expect(weeks).toHaveLength(4)
    expect(weeks[0][0].key).toBe('2027-02-01')
    expect(weeks[3][6].key).toBe('2027-02-28')
    expect(weeks.flat().every((d) => d.inMonth)).toBe(true)
  })

  it('handles a 6-row month', () => {
    // August 2026 starts on Saturday and has 31 days → 6 weeks.
    expect(buildMonthGrid('2026-08', []).weeks).toHaveLength(6)
  })

  it('places tasks on their due date and separates unscheduled ones', () => {
    const tasks = [
      t({ id: 'a', deadline: '2026-12-10T09:00:00Z' }),
      t({ id: 'b', deadline: '2026-12-10T18:00:00Z' }),
      t({ id: 'c', deadline: '2026-12-25T00:00:00Z' }),
      t({ id: 'nod' }),
    ]
    const { weeks, unscheduled } = buildMonthGrid('2026-12', tasks)
    const day = (k: string) => weeks.flat().find((d) => d.key === k)!
    expect(day('2026-12-10').tasks.map((x) => x.id)).toEqual(['a', 'b'])
    expect(day('2026-12-25').tasks.map((x) => x.id)).toEqual(['c'])
    expect(unscheduled.map((x) => x.id)).toEqual(['nod'])
  })

  it('shows a spill-over task in the adjacent month’s leading cells', () => {
    const { weeks } = buildMonthGrid('2026-12', [t({ id: 'n', deadline: '2026-11-30T12:00:00Z' })])
    expect(weeks[0][0].tasks.map((x) => x.id)).toEqual(['n'])
    expect(weeks[0][0].inMonth).toBe(false)
  })
})

describe('csvCell', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
    expect(csvCell('plain')).toBe('plain')
  })

  it('neutralises spreadsheet formula injection', () => {
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`)
    expect(csvCell('+1+1')).toBe("'+1+1")
    expect(csvCell('-2')).toBe("'-2")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
  })

  it('renders null/undefined as empty and keeps numbers', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(3)).toBe('3')
  })
})

describe('tasksToCsv', () => {
  it('writes a header and one row per task with resolved label names', () => {
    const labels = new Map([['l1', 'Bug'], ['l2', 'UI']])
    const csv = tasksToCsv(
      [
        t({ id: '1', title: 'Fix, then ship', status: 'doing', priority: 'high', deadline: '2026-12-10T09:00:00Z', owner: { full_name: 'Amy' }, label_ids: ['l1', 'l2', 'gone'], estimate_pomodoros: 3 }),
        t({ id: '2', title: 'Bare' }),
      ],
      labels
    )
    expect(csv.split('\r\n')).toEqual([
      'Title,Status,Priority,Due date,Assignee,Labels,Estimate (pomodoros)',
      '"Fix, then ship",doing,high,2026-12-10,Amy,Bug; UI,3',
      'Bare,backlog,medium,,,,0',
      '',
    ])
  })
})

describe('isOverdue', () => {
  const today = '2026-12-10'
  it('is true only for past-due unfinished tasks', () => {
    expect(isOverdue(t({ id: 'a', deadline: '2026-12-09T12:00:00.000Z' }), today)).toBe(true)
    expect(isOverdue(t({ id: 'b', deadline: '2026-12-10T12:00:00.000Z' }), today)).toBe(false) // due today is not overdue
    expect(isOverdue(t({ id: 'c', deadline: '2026-12-11T12:00:00.000Z' }), today)).toBe(false)
    expect(isOverdue(t({ id: 'd', deadline: '2026-12-01T12:00:00.000Z', status: 'done' }), today)).toBe(false)
    expect(isOverdue(t({ id: 'e' }), today)).toBe(false)
  })
})

describe('formatDueKey', () => {
  it('formats the stored calendar date without shifting it, in any timezone', () => {
    expect(formatDueKey('2026-12-10')).toBe('Dec 10')
    expect(formatDueKey('2027-01-01')).toBe('Jan 1')
  })
})
