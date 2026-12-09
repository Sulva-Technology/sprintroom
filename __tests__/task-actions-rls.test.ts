import { beforeEach, describe, expect, it, vi } from 'vitest'

const T = '11111111-1111-4111-8111-111111111111'
const P = '22222222-2222-4222-8222-222222222222'

let rowsBack: { id: string }[] = []
let dbError: { message: string } | null = null
const seen: { op: string; payload?: unknown }[] = []

// eq() is both awaitable (old call shape: no .select()) and chainable into .select() (new shape),
// so the same mock exercises the code before and after the fix.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      const chain = (op: string, payload?: unknown) => {
        seen.push({ op, payload })
        const result = () => ({ data: dbError ? null : rowsBack, error: dbError })
        return {
          eq: () => ({
            select: async () => result(),
            then: (res: (v: unknown) => unknown) => res({ error: dbError }),
          }),
        }
      }
      return { update: (p: unknown) => chain('update', p), delete: () => chain('delete') }
    },
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/workspace/active-workspace', () => ({ resolveActiveWorkspaceId: async () => null }))

import { deleteTask, updateTaskStatus } from '@/app/actions/tasks'

beforeEach(() => {
  rowsBack = [{ id: T }]
  dbError = null
  seen.length = 0
})

describe('updateTaskStatus under RLS', () => {
  it('succeeds when the row was changed', async () => {
    expect(await updateTaskStatus(T, 'done', { projectId: P })).toEqual({ success: true })
  })

  it('REPORTS FAILURE when RLS matched zero rows (it used to report success while nothing changed)', async () => {
    rowsBack = []
    const res = await updateTaskStatus(T, 'done', { projectId: P })
    expect(res.success).toBe(false)
    expect((res as any).error.message).toMatch(/not found|permission/i)
  })

  it('still reports a database error without leaking its text', async () => {
    dbError = { message: 'connection to 10.0.0.5 refused' }
    const res = await updateTaskStatus(T, 'done', { projectId: P })
    expect(res.success).toBe(false)
    expect((res as any).error.message).toBe('A database error occurred')
  })
})

describe('deleteTask under RLS', () => {
  it('succeeds when the row was deleted', async () => {
    expect(await deleteTask(T, P)).toEqual({ success: true })
  })

  it('REPORTS FAILURE when RLS matched zero rows (a viewer\'s delete used to look successful)', async () => {
    rowsBack = []
    const res = await deleteTask(T, P)
    expect(res.success).toBe(false)
    expect((res as any).error.message).toMatch(/not found|permission/i)
  })
})
