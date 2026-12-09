import { beforeEach, describe, expect, it, vi } from 'vitest'

const P = '22222222-2222-4222-8222-222222222222'
const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '11111111-1111-4111-8111-111111111112'
const T3 = '11111111-1111-4111-8111-111111111113'
const OWNER = '44444444-4444-4444-8444-444444444444'
const WS = '33333333-3333-4333-8333-333333333333'

const calls: { table: string; op: string; payload?: unknown; inIds?: unknown }[] = []
let rowsBack: any[] = []
let dbError: { message: string } | null = null
let user: { id: string } | null = { id: 'actor' }

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: (table: string) => {
      const rec: any = { table }
      const q: any = {
        update: (payload: unknown) => { rec.op = 'update'; rec.payload = payload; return q },
        delete: () => { rec.op = 'delete'; return q },
        insert: async (payload: unknown) => { calls.push({ table, op: 'insert', payload }); return { error: null } },
        in: (_col: string, ids: unknown) => { rec.inIds = ids; return q },
        select: async () => { calls.push(rec); return { data: dbError ? null : rowsBack, error: dbError } },
      }
      return q
    },
  }),
}))

import { bulkAssignOwner, bulkDeleteTasks, bulkUpdateTasks } from '@/app/actions/bulk'

beforeEach(() => {
  calls.length = 0
  rowsBack = []
  dbError = null
  user = { id: 'actor' }
})

describe('bulkUpdateTasks', () => {
  it('updates status for the selected ids and reports how many rows actually changed', async () => {
    rowsBack = [{ id: T1 }, { id: T2 }]
    const res = await bulkUpdateTasks(P, [T1, T2], { status: 'done' })
    expect(res).toEqual({ success: true, changed: 2 })
    expect(calls[0]).toMatchObject({ table: 'tasks', op: 'update', payload: { status: 'done' }, inIds: [T1, T2] })
  })

  it('reports FEWER than requested when RLS silently skips rows', async () => {
    rowsBack = [{ id: T1 }] // asked for 3, only 1 was permitted
    const res = await bulkUpdateTasks(P, [T1, T2, T3], { priority: 'high' })
    expect(res).toEqual({ success: true, changed: 1 })
  })

  it('rejects "blocked" (it needs a per-task reason)', async () => {
    const res = await bulkUpdateTasks(P, [T1], { status: 'blocked' })
    expect(res.success).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it.each([['workspace_id'], ['project_id'], ['owner_id'], ['created_by'], ['parent_id']])('refuses to write the %s column', async (col) => {
    const res = await bulkUpdateTasks(P, [T1], { status: 'done', [col]: '99999999-9999-4999-8999-999999999999' })
    expect(res.success).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('rejects an empty patch, an empty selection, a non-uuid id and an oversized selection', async () => {
    expect((await bulkUpdateTasks(P, [T1], {})).success).toBe(false)
    expect((await bulkUpdateTasks(P, [], { status: 'done' })).success).toBe(false)
    expect((await bulkUpdateTasks(P, ['not-a-uuid'], { status: 'done' })).success).toBe(false)
    const many = Array.from({ length: 201 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`)
    expect((await bulkUpdateTasks(P, many, { status: 'done' })).success).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('hides raw database errors', async () => {
    dbError = { message: 'permission denied for table secret_stuff' }
    const res = await bulkUpdateTasks(P, [T1], { status: 'done' })
    expect(res).toEqual({ success: false, error: { message: 'A database error occurred' } })
  })
})

describe('bulkAssignOwner', () => {
  it('assigns and logs one activity entry per task that really changed', async () => {
    rowsBack = [{ id: T1, project_id: P, workspace_id: WS }, { id: T2, project_id: P, workspace_id: WS }]
    const res = await bulkAssignOwner(P, [T1, T2, T3], OWNER)
    expect(res).toEqual({ success: true, changed: 2 })
    expect(calls[0]).toMatchObject({ op: 'update', payload: { owner_id: OWNER } })
    const activity = calls.find((c) => c.table === 'task_activity')!
    expect(activity.payload).toEqual([
      { task_id: T1, project_id: P, workspace_id: WS, user_id: 'actor', type: 'assigned', body: OWNER },
      { task_id: T2, project_id: P, workspace_id: WS, user_id: 'actor', type: 'assigned', body: OWNER },
    ])
  })

  it('can unassign, logging "unassigned"', async () => {
    rowsBack = [{ id: T1, project_id: P, workspace_id: WS }]
    await bulkAssignOwner(P, [T1], null)
    expect(calls[0]).toMatchObject({ payload: { owner_id: null } })
    expect((calls.find((c) => c.table === 'task_activity')!.payload as any[])[0]).toMatchObject({ type: 'unassigned', body: null })
  })

  it('writes no activity when RLS changed nothing', async () => {
    rowsBack = []
    const res = await bulkAssignOwner(P, [T1], OWNER)
    expect(res).toEqual({ success: true, changed: 0 })
    expect(calls.some((c) => c.table === 'task_activity')).toBe(false)
  })

  it('requires a signed-in user and valid ids', async () => {
    user = null
    expect((await bulkAssignOwner(P, [T1], OWNER)).success).toBe(false)
    user = { id: 'actor' }
    expect((await bulkAssignOwner(P, [T1], 'nope')).success).toBe(false)
  })
})

describe('bulkDeleteTasks', () => {
  it('deletes and reports the real count', async () => {
    rowsBack = [{ id: T1 }]
    const res = await bulkDeleteTasks(P, [T1, T2])
    expect(res).toEqual({ success: true, changed: 1 })
    expect(calls[0]).toMatchObject({ table: 'tasks', op: 'delete', inIds: [T1, T2] })
  })

  it('rejects invalid input without touching the database', async () => {
    expect((await bulkDeleteTasks(P, [])).success).toBe(false)
    expect(calls).toHaveLength(0)
  })
})
