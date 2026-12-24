import { buildHabits, type Habit, type HabitLog, type HabitRow } from '@/lib/habits'
import { dateKeyInTimeZone } from '@/lib/tasks/my-day'

/** Every habit with its streak, in the user's own time zone. */
export function habitsFrom(
  rhythms: { id: string; weekly_rhythm_tasks: HabitRow[] }[],
  logs: HabitLog[],
  todayKey: string,
  timeZone: string | null | undefined,
): Habit[] {
  const dayOf = (iso: string) => dateKeyInTimeZone(new Date(iso), timeZone)
  return rhythms.flatMap((r) => buildHabits({ id: r.id, rows: r.weekly_rhythm_tasks ?? [] }, logs, todayKey, dayOf))
}

export interface WeeklyRhythmTask {
  id: string
  title: string
  day_of_week: number
}

export interface WeeklyRhythmTemplateLike {
  id: string
  weekly_rhythm_tasks: WeeklyRhythmTask[]
}

export interface WeeklyRhythmLogLike {
  rhythm_task_id: string
  completed_at: string
}

export interface GroupedWeeklyRhythmTask {
  id: string
  title: string
  taskIdsByDay: Partial<Record<number, string>>
}

export interface WeeklyRhythmProgress {
  scheduled: number
  completed: number
  completionRate: number
}

export interface WeeklyRhythmSummary {
  totalScheduled: number
  totalCompleted: number
  completionRate: number
  dueToday: number
  completedToday: number
  todayCompletionRate: number
  byRhythmId: Record<string, WeeklyRhythmProgress>
}

export function groupWeeklyRhythmTasks(tasks: WeeklyRhythmTask[]): GroupedWeeklyRhythmTask[] {
  const groupedTasks = new Map<string, GroupedWeeklyRhythmTask>()

  for (const task of tasks) {
    const existingTask = groupedTasks.get(task.title)

    if (existingTask) {
      existingTask.taskIdsByDay[task.day_of_week] = task.id
      continue
    }

    groupedTasks.set(task.title, {
      id: task.id,
      title: task.title,
      taskIdsByDay: {
        [task.day_of_week]: task.id,
      },
    })
  }

  return Array.from(groupedTasks.values())
}

function toPercent(completed: number, scheduled: number) {
  if (scheduled === 0) return 0
  return Math.round((completed / scheduled) * 100)
}

export function calculateWeeklyRhythmSummary({
  rhythms,
  logs,
  today,
}: {
  rhythms: WeeklyRhythmTemplateLike[]
  logs: WeeklyRhythmLogLike[]
  today: string
}): WeeklyRhythmSummary {
  const todayDayOfWeek = new Date(`${today}T00:00:00`).getDay()
  const taskIds = new Set<string>()
  const taskToRhythmId = new Map<string, string>()
  const byRhythmId: Record<string, WeeklyRhythmProgress> = {}

  let totalScheduled = 0
  let dueToday = 0

  for (const rhythm of rhythms) {
    const scheduled = rhythm.weekly_rhythm_tasks?.length ?? 0
    totalScheduled += scheduled
    dueToday += rhythm.weekly_rhythm_tasks.filter(
      (task) => task.day_of_week === todayDayOfWeek
    ).length

    byRhythmId[rhythm.id] = {
      scheduled,
      completed: 0,
      completionRate: 0,
    }

    for (const task of rhythm.weekly_rhythm_tasks) {
      taskIds.add(task.id)
      taskToRhythmId.set(task.id, rhythm.id)
    }
  }

  const relevantLogs = logs.filter((log) => taskIds.has(log.rhythm_task_id))
  const totalCompleted = relevantLogs.length
  const completedToday = relevantLogs.filter(
    (log) => log.completed_at === today
  ).length

  for (const log of relevantLogs) {
    const rhythmId = taskToRhythmId.get(log.rhythm_task_id)
    if (!rhythmId) continue

    byRhythmId[rhythmId].completed += 1
  }

  for (const rhythmId of Object.keys(byRhythmId)) {
    const progress = byRhythmId[rhythmId]
    progress.completionRate = toPercent(progress.completed, progress.scheduled)
  }

  return {
    totalScheduled,
    totalCompleted,
    completionRate: toPercent(totalCompleted, totalScheduled),
    dueToday,
    completedToday,
    todayCompletionRate: toPercent(completedToday, dueToday),
    byRhythmId,
  }
}

export interface StoredRhythmTask {
  id: string
  title: string
  day_of_week: number
  reminder_time: string | null
}

export interface WantedRhythmTask {
  title: string
  day_of_week: number
  reminder_time: string | null
  /** The habit's title before this edit, when it already existed. */
  was?: string | null
}

/**
 * What to change so the stored rows match an edited rhythm. Rows that stay,
 * renamed ones included, are kept rather than recreated: every tick, and so
 * every streak, hangs off their ids. Same rule as diffRhythmTasks in
 * mobile/src/core/rhythms.ts.
 */
export function diffRhythmTasks(existing: StoredRhythmTask[], wanted: WantedRhythmTask[]) {
  const titles = new Set(existing.map((row) => row.title))
  // The old name may be out of date, e.g. already renamed on the phone.
  const renamedFrom = (t: WantedRhythmTask) => (t.was && titles.has(t.was) ? t.was : null)
  const claims = new Map<string, WantedRhythmTask>()
  const insert: WantedRhythmTask[] = []
  // Habits that say what they used to be called come first: a new habit may
  // reuse the old name of one that was renamed.
  const seen = new Set<string>()
  for (const task of [...wanted.filter(renamedFrom), ...wanted.filter((t) => !renamedFrom(t))]) {
    if (seen.has(`${task.title}::${task.day_of_week}`)) continue
    seen.add(`${task.title}::${task.day_of_week}`)
    const key = `${renamedFrom(task) ?? task.title}::${task.day_of_week}`
    if (claims.has(key)) insert.push(task)
    else claims.set(key, task)
  }

  const remove: string[] = []
  const rename: { id: string; title: string }[] = []
  const remind: { id: string; reminder_time: string | null }[] = []
  for (const row of existing) {
    const key = `${row.title}::${row.day_of_week}`
    const task = claims.get(key)
    if (!task) {
      remove.push(row.id)
      continue
    }
    claims.delete(key)
    if (task.title !== row.title) rename.push({ id: row.id, title: task.title })
    if ((row.reminder_time?.slice(0, 5) ?? null) !== task.reminder_time) {
      remind.push({ id: row.id, reminder_time: task.reminder_time })
    }
  }
  insert.push(...claims.values())
  return { remove, rename, remind, insert }
}
