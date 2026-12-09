import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDuplicate, buildSubtaskCopies, copyTitle, MAX_TITLE } from '@/lib/tasks/duplicate'

describe('copyTitle', () => {
  it('prefixes, does not stack, and trims', () => {
    expect(copyTitle('Ship it')).toBe('Copy of Ship it')
    expect(copyTitle('  Ship it  ')).toBe('Copy of Ship it')
    expect(copyTitle('Copy of Ship it')).toBe('Copy of Ship it')
  })
  it('never exceeds the title limit the database/zod enforce', () => {
    const t = copyTitle('x'.repeat(500))
    expect(t.length).toBeLessThanOrEqual(MAX_TITLE)
    expect(t.startsWith('Copy of x')).toBe(true)
    expect(t.endsWith('…')).toBe(true)
  })
})

describe('buildDuplicate', () => {
  const source = {
    title: 'Write spec', description: 'Details', priority: 'urgent', deadline: '2026-12-22T12:00:00.000Z',
    owner_id: 'u1', estimate_pomodoros: 4, project_id: 'p1', parent_id: null,
    // Things that must NOT survive, smuggled in on purpose:
    id: 'old', status: 'done', blocked_reason: 'waiting', cycle_id: 'c1', carry_over_count: 3, created_by: 'u9', workspace_id: 'w1',
  } as any

  it('keeps what describes the work and starts in backlog', () => {
    expect(buildDuplicate(source)).toEqual({
      project_id: 'p1', title: 'Copy of Write spec', description: 'Details', priority: 'urgent',
      status: 'backlog', deadline: '2026-12-22T12:00:00.000Z', owner_id: 'u1', estimate_pomodoros: 4,
    })
  })

  it('drops progress, history and server-owned columns', () => {
    const copy = buildDuplicate(source) as Record<string, unknown>
    for (const key of ['id', 'blocked_reason', 'cycle_id', 'carry_over_count', 'created_by', 'workspace_id']) expect(copy).not.toHaveProperty(key)
    expect(copy.status).toBe('backlog') // a done task does not stay done
  })

  it('omits empty optional fields instead of sending nulls, and defaults priority', () => {
    expect(buildDuplicate({ title: 'T', project_id: 'p1', priority: null, description: null, deadline: null, owner_id: null, estimate_pomodoros: 0 }))
      .toEqual({ project_id: 'p1', title: 'Copy of T', priority: 'medium', status: 'backlog' })
  })

  it('a duplicated subtask stays under the same parent', () => {
    expect(buildDuplicate({ title: 'Sub', project_id: 'p1', parent_id: 'parent' }).parent_id).toBe('parent')
  })
})

describe('buildSubtaskCopies', () => {
  it('copies each child under the new parent, unfinished, in order', () => {
    expect(buildSubtaskCopies({ parent_id: null }, [{ title: 'a' }, { title: 'b' }], 'new', 'p1')).toEqual([
      { project_id: 'p1', parent_id: 'new', title: 'a', priority: 'medium', status: 'backlog' },
      { project_id: 'p1', parent_id: 'new', title: 'b', priority: 'medium', status: 'backlog' },
    ])
  })
  it('copies nothing for a task that is itself a subtask (depth is capped at one level)', () => {
    expect(buildSubtaskCopies({ parent_id: 'x' }, [{ title: 'a' }], 'new', 'p1')).toEqual([])
  })
})

// ---------------------------------------------------------------- the action
const T = '11111111-1111-4111-8111-111111111111'
const P = '22222222-2222-4222-8222-222222222222'
const log: { table: string; op: string; payload?: unknown }[] = []
let state: any

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        order: async () => ({ data: state.children, error: state.childReadError }),
        maybeSingle: async () => ({ data: state.source, error: state.readError }),
        single: async () => ({ data: state.insertError ? null : { id: 'new-id' }, error: state.insertError }),
        insert: (payload: unknown) => {
          log.push({ table, op: 'insert', payload })
          const fail = table === 'task_labels' ? state.labelInsertError : Array.isArray(payload) ? state.childInsertError : state.insertError
          const r: any = Promise.resolve({ error: fail })
          r.select = () => ({ single: async () => ({ data: state.insertError ? null : { id: 'new-id' }, error: state.insertError }) })
          return r
        },
        then: (res: (v: unknown) => unknown) => res({ data: table === 'task_labels' ? state.labels : state.children, error: table === 'task_labels' ? state.labelReadError : state.childReadError }),
      }
      return q
    },
  }),
}))

import { duplicateTask } from '@/app/actions/duplicate-task'

beforeEach(() => {
  log.length = 0
  state = {
    source: { title: 'Spec', description: null, priority: 'high', deadline: null, owner_id: null, estimate_pomodoros: 2, project_id: P, parent_id: null },
    children: [{ title: 'Draft' }, { title: 'Review' }], labels: [{ label_id: 'l1' }, { label_id: 'l2' }],
  }
})

describe('duplicateTask', () => {
  it('copies the task, its labels and its subtasks', async () => {
    expect(await duplicateTask(T, P)).toEqual({ success: true, id: 'new-id' })
    expect(log.map((l) => l.table)).toEqual(['tasks', 'task_labels', 'tasks'])
    expect(log[1].payload).toEqual([{ task_id: 'new-id', label_id: 'l1' }, { task_id: 'new-id', label_id: 'l2' }])
    expect((log[2].payload as any[]).map((c) => [c.parent_id, c.title])).toEqual([['new-id', 'Draft'], ['new-id', 'Review']])
  })

  it('does not copy subtasks when the source is itself a subtask', async () => {
    state.source.parent_id = 'parent'
    await duplicateTask(T, P)
    expect(log.filter((l) => l.table === 'tasks' && Array.isArray(l.payload))).toHaveLength(0)
  })

  it('reports Task not found when the source is invisible (RLS) or gone, and creates nothing', async () => {
    state.source = null
    expect(await duplicateTask(T, P)).toEqual({ success: false, error: { message: 'Task not found' } })
    expect(log).toHaveLength(0)
  })

  it('maps an RLS refusal on the insert to a permission message', async () => {
    state.insertError = { code: '42501', message: 'new row violates row-level security policy' }
    expect(await duplicateTask(T, P)).toEqual({ success: false, error: { message: 'You do not have permission to create tasks here' } })
  })

  it('succeeds with a WARNING naming what could not be copied, rather than hiding a partial result', async () => {
    state.labelInsertError = { message: 'boom' }
    state.childInsertError = { message: 'boom' }
    expect(await duplicateTask(T, P)).toEqual({ success: true, id: 'new-id', warning: 'Duplicated, but the labels and subtasks could not be copied' })
  })

  it('rejects non-uuid input before touching the database', async () => {
    expect((await duplicateTask('nope', P)).success).toBe(false)
    expect(log).toHaveLength(0)
  })
})
