import { TASK_PRIORITIES, TASK_STATUSES } from '@/lib/tasks/updatable-fields'
import { addDaysToKey } from '@/lib/dates'

/** Pure logic behind the project views (list / table / calendar) and CSV export. */

export const TASK_VIEWS = ['board', 'list', 'table', 'calendar'] as const
export type TaskView = (typeof TASK_VIEWS)[number]

/** Anything unrecognised (a stale bookmark, a typo in the URL) falls back to the board. */
export function parseView(value: unknown): TaskView {
  return (TASK_VIEWS as readonly string[]).includes(value as string) ? (value as TaskView) : 'board'
}

export type ViewTask = {
  id: string
  title: string
  status: string
  priority?: string | null
  deadline?: string | null
  owner_id?: string | null
  owner?: { full_name?: string | null } | null
  label_ids?: string[]
  cycle_id?: string | null
  estimate_pomodoros?: number | null
}

// ---------------------------------------------------------------- sorting

export const SORT_KEYS = ['title', 'status', 'priority', 'deadline', 'owner'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type SortDir = 'asc' | 'desc'
export type SortState = { key: SortKey; dir: SortDir }

/** Higher = more urgent. Unknown priorities rank as `medium` (the column default). */
export function priorityRank(priority: string | null | undefined): number {
  const i = (TASK_PRIORITIES as readonly string[]).indexOf(priority ?? 'medium')
  return i === -1 ? (TASK_PRIORITIES as readonly string[]).indexOf('medium') : i
}

export function statusRank(status: string): number {
  const i = (TASK_STATUSES as readonly string[]).indexOf(status)
  return i === -1 ? TASK_STATUSES.length : i
}

function dueKey(t: ViewTask): string | null {
  return t.deadline ? t.deadline.slice(0, 10) : null
}

/**
 * Stable sort. Tasks with no due date / no owner always sink to the bottom,
 * whichever direction is chosen — "no value" is never the interesting end.
 */
export function sortTasks<T extends ViewTask>(tasks: T[], { key, dir }: SortState): T[] {
  const sign = dir === 'asc' ? 1 : -1
  const indexed = tasks.map((task, index) => ({ task, index }))

  indexed.sort((a, b) => {
    let cmp = 0
    switch (key) {
      case 'title':
        cmp = a.task.title.localeCompare(b.task.title, undefined, { sensitivity: 'base', numeric: true })
        break
      case 'status':
        cmp = statusRank(a.task.status) - statusRank(b.task.status)
        break
      case 'priority':
        cmp = priorityRank(a.task.priority) - priorityRank(b.task.priority)
        break
      case 'deadline': {
        const da = dueKey(a.task)
        const db = dueKey(b.task)
        if (da === null || db === null) {
          if (da === db) return a.index - b.index
          return da === null ? 1 : -1 // nulls last, ignoring direction
        }
        cmp = da < db ? -1 : da > db ? 1 : 0
        break
      }
      case 'owner': {
        const na = a.task.owner?.full_name ?? null
        const nb = b.task.owner?.full_name ?? null
        if (na === null || nb === null) {
          if (na === nb) return a.index - b.index
          return na === null ? 1 : -1
        }
        cmp = na.localeCompare(nb, undefined, { sensitivity: 'base' })
        break
      }
    }
    return cmp === 0 ? a.index - b.index : cmp * sign
  })

  return indexed.map((x) => x.task)
}

/** Clicking the active column flips direction; clicking a new one starts ascending. */
export function nextSort(current: SortState | null, key: SortKey): SortState {
  if (current && current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  return { key, dir: 'asc' }
}

// --------------------------------------------------------------- grouping

export type StatusGroup<T> = { status: string; tasks: T[] }

/** One group per status, in workflow order. Empty groups are kept so a status can still receive a task. */
export function groupByStatus<T extends ViewTask>(tasks: T[]): StatusGroup<T>[] {
  const groups = new Map<string, T[]>(TASK_STATUSES.map((s) => [s, []]))
  for (const task of tasks) {
    const bucket = groups.get(task.status)
    if (bucket) bucket.push(task)
    else groups.set(task.status, [task]) // tolerate a status we don't know about rather than dropping the task
  }
  return Array.from(groups, ([status, list]) => ({ status, tasks: list }))
}

// --------------------------------------------------------------- calendar

export type MonthKey = string // 'YYYY-MM'

export function monthKeyOf(dateKey: string): MonthKey {
  return dateKey.slice(0, 7)
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}

export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export type CalendarDay<T> = { key: string; inMonth: boolean; tasks: T[] }
export type CalendarMonth<T> = { month: MonthKey; weeks: CalendarDay<T>[][]; unscheduled: T[] }

/**
 * A month as full weeks (Monday-first), so the grid is always a rectangle.
 * Tasks land on the day of their deadline's calendar date; those with no
 * deadline are returned separately so they stay reachable instead of vanishing.
 * Only the weeks that touch the month are produced (4–6 rows).
 */
export function buildMonthGrid<T extends ViewTask>(month: MonthKey, tasks: T[]): CalendarMonth<T> {
  const first = `${month}-01`
  // JS getUTCDay: 0=Sun..6=Sat → Monday-first offset 0..6
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7
  const gridStart = addDaysToKey(first, -offset)
  const lastOfMonth = addDaysToKey(shiftMonth(month, 1) + '-01', -1)

  const byDay = new Map<string, T[]>()
  const unscheduled: T[] = []
  for (const task of tasks) {
    const key = dueKey(task)
    if (key === null) {
      unscheduled.push(task)
      continue
    }
    const list = byDay.get(key)
    if (list) list.push(task)
    else byDay.set(key, [task])
  }

  const weeks: CalendarDay<T>[][] = []
  let cursor = gridStart
  while (cursor <= lastOfMonth) {
    const week: CalendarDay<T>[] = []
    for (let i = 0; i < 7; i++) {
      week.push({ key: cursor, inMonth: monthKeyOf(cursor) === month, tasks: byDay.get(cursor) ?? [] })
      cursor = addDaysToKey(cursor, 1)
    }
    weeks.push(week)
  }
  return { month, weeks, unscheduled }
}

// -------------------------------------------------------------------- CSV

/**
 * Cells starting with = + - @ (or tab / CR) are executed as formulas by Excel and
 * Sheets. Task titles are user-controlled, so an exported "=HYPERLINK(...)" title
 * would run on whoever opens the file. A leading apostrophe neutralises it.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export const CSV_HEADER = ['Title', 'Status', 'Priority', 'Due date', 'Assignee', 'Labels', 'Estimate (pomodoros)'] as const

export function tasksToCsv<T extends ViewTask>(tasks: T[], labelNameById: Map<string, string>): string {
  const rows = tasks.map((t) => [
    t.title,
    t.status,
    t.priority ?? 'medium',
    dueKey(t) ?? '',
    t.owner?.full_name ?? '',
    (t.label_ids ?? []).map((id) => labelNameById.get(id)).filter(Boolean).join('; '),
    t.estimate_pomodoros ?? 0,
  ])
  return [CSV_HEADER as readonly unknown[], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------- display

/** Overdue = due before today (in the viewer's timezone, via `todayKey`) and not finished. */
export function isOverdue(task: ViewTask, todayKey: string): boolean {
  const due = dueKey(task)
  return due !== null && due < todayKey && task.status !== 'done'
}

/** `2026-12-10` → `Dec 10`. Rendered in UTC so the stored calendar date never shifts a day. */
export function formatDueKey(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function taskDueKey(task: ViewTask): string | null {
  return dueKey(task)
}
