import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveRhythmTemplate, getTodaysReminders } from '@/app/actions/rhythm'

/** A tiny in-memory database with the one rule that matters here: deleting a habit row deletes its ticks. */
type Row = Record<string, any>
const store = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, ids: 0 }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => {
  const children: Record<string, [string, string][]> = {
    weekly_rhythm_tasks: [['weekly_rhythm_logs', 'rhythm_task_id'], ['task_reminders', 'rhythm_task_id']],
  }
  const remove = (table: string, gone: Row[]) => {
    store.tables[table] = store.tables[table].filter((r) => !gone.includes(r))
    for (const [child, column] of children[table] ?? []) {
      remove(child, store.tables[child].filter((r) => gone.some((g) => g.id === r[column])))
    }
  }
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let act: (rows: Row[]) => Row[] = (rows) => rows
    let cols = ''
    const embed = (r: Row): Row => ({
      ...r,
      ...(table === 'weekly_rhythm_tasks' && cols.includes('task_reminders')
        ? { task_reminders: store.tables.task_reminders.filter((m) => m.rhythm_task_id === r.id) }
        : {}),
      ...(table === 'task_reminders' && cols.includes('weekly_rhythm_tasks')
        ? { weekly_rhythm_tasks: { ...store.tables.weekly_rhythm_tasks.find((t) => t.id === r.rhythm_task_id), weekly_rhythm_templates: { name: 'Morning' } } }
        : {}),
    })
    const value = (r: Row, path: string) => path.split('.').reduce((v: any, k) => v?.[k], r)
    const run = () => act(store.tables[table].filter((r) => filters.every((f) => f(embed(r))))).map(embed)
    const put = (values: Row | Row[]) => {
      const rows = [values].flat().map((v) => ({ ...v, id: v.id ?? `new-${++store.ids}` }))
      const old = store.tables[table].filter((r) => !rows.some((n) => n.id === r.id))
      store.tables[table] = [...old, ...rows]
      act = () => rows
    }
    const q: any = {
      select: (c = '*') => ((cols = c), q),
      eq: (path: string, v: unknown) => (filters.push((r) => value(r, path) === v), q),
      in: (path: string, vs: unknown[]) => (filters.push((r) => vs.includes(value(r, path))), q),
      insert: (v: Row | Row[]) => (put(v), q),
      upsert: (v: Row | Row[]) => (put(v), q),
      update: (v: Row) => ((act = (rows) => rows.map((r) => Object.assign(r, v))), q),
      delete: () => ((act = (rows) => (remove(table, rows), rows)), q),
      order: () => q,
      single: async () => ({ data: run()[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok: any, no: any) => Promise.resolve({ data: run(), error: null }).then(ok, no),
    }
    return q
  }
  return {
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from }),
  }
})

beforeEach(() => {
  store.ids = 0
  store.tables = {
    weekly_rhythm_templates: [{ id: 'r1', user_id: 'u1', name: 'Morning', description: null }],
    weekly_rhythm_tasks: [
      { id: 'mon', template_id: 'r1', title: 'Pray', day_of_week: 1 },
      { id: 'tue', template_id: 'r1', title: 'Pray', day_of_week: 2 },
    ],
    weekly_rhythm_logs: [
      { id: 'l1', user_id: 'u1', rhythm_task_id: 'mon', completed_at: '2026-12-21' },
      { id: 'l2', user_id: 'u1', rhythm_task_id: 'tue', completed_at: '2026-12-22' },
    ],
    task_reminders: [{ id: 'm1', user_id: 'u1', rhythm_task_id: 'mon', type: 'alarm', reminder_time: '06:00:00', is_enabled: true }],
  }
})

const ticks = () => store.tables.weekly_rhythm_logs.map((l) => l.id)
const day = (title: string, day_of_week: number, more = {}) => ({ title, day_of_week, reminder_time: null, ...more })

describe('editing a rhythm on the web', () => {
  it('keeps every tick when only the rhythm name changes', async () => {
    const res = await saveRhythmTemplate({ id: 'r1', name: 'Early start', tasks: [day('Pray', 1, { reminder_time: '06:00' }), day('Pray', 2)] })
    expect(res.success).toBe(true)
    expect(store.tables.weekly_rhythm_templates[0].name).toBe('Early start')
    expect(ticks()).toEqual(['l1', 'l2'])
    expect(store.tables.task_reminders.map((r) => r.id)).toEqual(['m1'])
  })

  it('keeps ticks through a rename, a new day and a new reminder', async () => {
    const tasks = [1, 2, 3].map((d) => day('Pray and read', d, { was: 'Pray', reminder_time: '05:30' }))
    expect((await saveRhythmTemplate({ id: 'r1', name: 'Morning', tasks })).success).toBe(true)
    expect(ticks()).toEqual(['l1', 'l2'])
    expect(store.tables.weekly_rhythm_tasks.map((t) => [t.title, t.day_of_week])).toEqual([['Pray and read', 1], ['Pray and read', 2], ['Pray and read', 3]])
    expect(store.tables.task_reminders).toHaveLength(3)
    expect(store.tables.task_reminders.every((r) => r.reminder_time === '05:30')).toBe(true)
  })

  it('removes only the habit that was taken out', async () => {
    await saveRhythmTemplate({ id: 'r1', name: 'Morning', tasks: [day('Pray', 1)] })
    expect(ticks()).toEqual(['l1'])
  })

  it('creates a new rhythm with its reminders', async () => {
    const res = await saveRhythmTemplate({ name: 'Evening', tasks: [day('Plan tomorrow', 5, { reminder_time: '20:00' })] })
    expect(res.success).toBe(true)
    const added = store.tables.weekly_rhythm_tasks.find((t) => t.title === 'Plan tomorrow')!
    expect(store.tables.task_reminders.find((r) => r.rhythm_task_id === added.id)?.reminder_time).toBe('20:00')
  })
})

it("reads reminders for the user's own day, not the server's", async () => {
  // 21 Dec is a Monday whose habit is ticked; the server's clock is irrelevant.
  expect(await getTodaysReminders(1, '2026-12-21')).toEqual([])
  expect(await getTodaysReminders(1, '2026-12-28')).toMatchObject([{ rhythmTaskId: 'mon', time: '06:00' }])
})
