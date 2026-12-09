import { beforeEach, describe, expect, it, vi } from 'vitest'

const P = '22222222-2222-4222-8222-222222222222'
const T = '11111111-1111-4111-8111-111111111111'
const E = '55555555-5555-4555-8555-555555555555'

const inserts: { table: string; payload: any }[] = []
let insertError: { code?: string; message: string } | null = null
let deleteRows: any[] = []
let deleteError: { code?: string; message: string } | null = null
const revalidated: string[] = []

vi.mock('next/cache', () => ({ revalidatePath: (p: string) => { revalidated.push(p) } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => ({
      insert: async (payload: unknown) => { inserts.push({ table, payload }); return { error: insertError } },
      delete: () => ({ eq: () => ({ select: async () => ({ data: deleteError ? null : deleteRows, error: deleteError }) }) }),
    }),
  }),
}))

import { deleteTimeEntry, logTime } from '@/app/actions/time-entries'
import { friendlyTimeError } from '@/lib/tasks/time-errors'

beforeEach(() => {
  inserts.length = 0
  revalidated.length = 0
  insertError = null
  deleteRows = [{ id: E }]
  deleteError = null
})

describe('logTime', () => {
  it('inserts minutes and note but never workspace_id or user_id (the database owns those)', async () => {
    const res = await logTime(T, P, 90, { note: '  spec review  ', entryDate: '2026-12-08' })
    expect(res).toEqual({ success: true })
    expect(inserts).toEqual([{ table: 'time_entries', payload: { task_id: T, minutes: 90, entry_date: '2026-12-08', note: 'spec review' } }])
    expect(Object.keys(inserts[0].payload)).not.toContain('user_id')
    expect(Object.keys(inserts[0].payload)).not.toContain('workspace_id')
    expect(revalidated).toContain(`/dashboard/projects/${P}`)
  })

  it('omits entry_date when none is given so the database default (today) applies, and nulls an empty note', async () => {
    await logTime(T, P, 15, { note: '' })
    expect(inserts[0].payload).toEqual({ task_id: T, minutes: 15, note: null })
  })

  it.each([
    [0, /at least 1 minute/], [-5, /at least 1 minute/], [1441, /24 hours/], [1.5, /./], [Number.NaN, /./],
  ])('rejects %s minutes before touching the database', async (minutes, msg) => {
    const res = await logTime(T, P, minutes as number)
    expect(res.success).toBe(false)
    if (!res.success) expect(res.error.message).toMatch(msg)
    expect(inserts).toHaveLength(0)
  })

  it.each(['2026-02-30', '2026-13-01', '12/08/2026', 'yesterday', '2026-12-8'])('rejects the date %j', async (d) => {
    const res = await logTime(T, P, 30, { entryDate: d })
    expect(res).toMatchObject({ success: false, error: { message: 'Invalid date' } })
    expect(inserts).toHaveLength(0)
  })

  it('rejects a note over 500 characters and a non-uuid task', async () => {
    expect((await logTime(T, P, 30, { note: 'x'.repeat(501) })).success).toBe(false)
    expect((await logTime('nope', P, 30)).success).toBe(false)
    expect(inserts).toHaveLength(0)
  })

  it('translates an RLS refusal (viewer) into a permission message', async () => {
    insertError = { code: '42501', message: 'new row violates row-level security policy for table "time_entries"' }
    expect(await logTime(T, P, 30)).toEqual({ success: false, error: { message: 'You do not have permission to log time on this task' } })
    expect(revalidated).toHaveLength(0)
  })

  it('does not leak raw database text for unknown errors', async () => {
    insertError = { code: 'XX000', message: 'connection to server at 10.0.0.5 failed' }
    const res = await logTime(T, P, 30)
    expect(res).toEqual({ success: false, error: { message: 'Something went wrong. Please try again.' } })
  })
})

describe('deleteTimeEntry', () => {
  it('removes an entry and revalidates', async () => {
    expect(await deleteTimeEntry(E, P)).toEqual({ success: true })
    expect(revalidated).toContain(`/dashboard/projects/${P}`)
  })

  it('RLS silently matching zero rows is reported as a failure, not success', async () => {
    deleteRows = []
    expect(await deleteTimeEntry(E, P)).toEqual({ success: false, error: { message: 'You can only remove your own time entries' } })
    expect(revalidated).toHaveLength(0)
  })

  it('surfaces a database error through the friendly mapper', async () => {
    deleteError = { code: '42501', message: 'permission denied' }
    expect(await deleteTimeEntry(E, P)).toEqual({ success: false, error: { message: 'You do not have permission to log time on this task' } })
  })

  it('rejects a non-uuid id', async () => {
    expect((await deleteTimeEntry('x', P)).success).toBe(false)
  })
})

describe('friendlyTimeError', () => {
  it.each([
    [{ message: 'violates check constraint "time_entries_minutes_range"' }, 'Enter a duration between 1 minute and 24 hours'],
    [{ message: 'violates check constraint "time_entries_note_length"' }, 'Note is too long (500 characters max)'],
    [{ message: 'Task not found', code: '23503' }, 'Task not found'],
    [null, 'Something went wrong'],
  ])('%j', (err, text) => expect(friendlyTimeError(err as any)).toBe(text))
})
