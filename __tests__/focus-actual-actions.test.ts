import { beforeEach, describe, expect, it, vi } from 'vitest'

const START = new Date('2026-12-10T10:00:00.000Z').getTime()
let now = START
let row: any
let updates: any[] = []
let updateRows: any[] = [{ id: 's1' }]
let updateError: any = null

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/navigation', () => ({ redirect: () => { throw new Error('redirect') } }))
vi.mock('@/app/actions/workspaces', () => ({ getActiveWorkspaceId: async () => null }))
vi.mock('@/lib/workspace/active-workspace', () => ({ pickActiveWorkspaceId: () => null, resolveActiveWorkspaceId: async () => null }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        is: () => q,
        maybeSingle: async () => ({ data: row }),
        single: async () => ({ data: row }),
        update: (payload: unknown) => {
          if (table === 'focus_sessions') updates.push(payload)
          const r: any = { eq: () => r, is: () => r, select: async () => ({ data: updateError ? null : updateRows, error: updateError }), then: (res: any) => res({ error: updateError }) }
          return r
        },
        insert: async () => ({ error: null }),
      }
      return q
    },
  }),
}))

import { completeFocusSessionCore, stopFocusClock } from '@/app/actions/focus'

const at = (min: number, sec = 0) => START + (min * 60 + sec) * 1000
const session = (over: Record<string, unknown> = {}) => ({
  id: 's1', status: 'active', user_id: 'u1', task_id: null, started_at: new Date(START).toISOString(), duration_minutes: 25,
  paused_at: null, total_paused_seconds: 0, actual_seconds: null, tasks: null, project_id: null, workspace_id: 'w', ...over,
})

beforeEach(() => {
  vi.useFakeTimers()
  now = START
  updates = []
  updateRows = [{ id: 's1' }]
  updateError = null
  row = session()
})

function setNow(ms: number) { now = ms; vi.setSystemTime(ms) }

describe('completeFocusSessionCore records the time actually worked', () => {
  it('a full session records the planned length', async () => {
    setNow(at(25, 5))
    await completeFocusSessionCore('s1', 'done', true, 0)
    expect(updates[0]).toMatchObject({ status: 'completed', actual_seconds: 1500 })
  })

  it('a session left open for hours is capped at the plan (not 5 hours)', async () => {
    setNow(at(300))
    await completeFocusSessionCore('s1', 'done', true, 0)
    expect(updates[0].actual_seconds).toBe(1500)
  })

  it('REGRESSION: ending after 2 minutes used to be credited as the full 25; it now records 2 minutes', async () => {
    row = session({ actual_seconds: 120 }) // "End early" stopped the clock at 2:00
    setNow(at(90)) // the note is written an hour and a half later
    await completeFocusSessionCore('s1', 'quick fix', true, 0)
    expect(updates[0].actual_seconds).toBe(120)
  })

  it('pauses are not worked time', async () => {
    row = session({ total_paused_seconds: 600 })
    setNow(at(20))
    await completeFocusSessionCore('s1', 'x', true, 0)
    expect(updates[0].actual_seconds).toBe(600)
  })

  it('with no stop recorded, a client hint may lower the time but never raise it', async () => {
    setNow(at(10))
    await completeFocusSessionCore('s1', 'x', true, 0, 90)
    expect(updates[0].actual_seconds).toBe(90)
    await completeFocusSessionCore('s1', 'x', true, 0, 99_999)
    expect(updates[1].actual_seconds).toBe(600)
  })

  it('clears a pause that was still open when the session was completed', async () => {
    row = session({ paused_at: new Date(at(5)).toISOString() })
    setNow(at(30))
    await completeFocusSessionCore('s1', 'x', true, 0)
    expect(updates[0]).toMatchObject({ paused_at: null, actual_seconds: 300 })
  })

  it('REGRESSION: a refused UPDATE (RLS matched zero rows) used to report success; now it fails', async () => {
    updateRows = []
    const res = await completeFocusSessionCore('s1', 'x', true, 0)
    expect(res).toMatchObject({ success: false, error: 'Could not save the session' })
  })

  it('reports a database error as a failure', async () => {
    updateError = { message: 'boom' }
    expect((await completeFocusSessionCore('s1', 'x', true, 0)).success).toBe(false)
  })

  it('is a no-op success for an already-completed session (offline retry safe), and records nothing twice', async () => {
    row = session({ status: 'completed' })
    expect((await completeFocusSessionCore('s1', 'x', true, 0)).success).toBe(true)
    expect(updates).toHaveLength(0)
  })
})

describe('stopFocusClock (End early)', () => {
  it('fixes the time worked at the moment it is called', async () => {
    setNow(at(2))
    expect(await stopFocusClock('s1')).toEqual({ success: true, actualSeconds: 120 })
    expect(updates[0]).toEqual({ actual_seconds: 120, paused_at: null })
  })

  it('excludes pauses, including one still in progress', async () => {
    row = session({ total_paused_seconds: 60, paused_at: new Date(at(5)).toISOString() })
    setNow(at(30))
    expect(await stopFocusClock('s1')).toEqual({ success: true, actualSeconds: 240 })
  })

  it('is idempotent: a second stop keeps the first recorded time and writes nothing', async () => {
    row = session({ actual_seconds: 120 })
    setNow(at(10))
    expect(await stopFocusClock('s1')).toEqual({ success: true, actualSeconds: 120 })
    expect(updates).toHaveLength(0)
  })

  it('refuses a session that is not running, or not yours / not found', async () => {
    row = session({ status: 'completed' })
    expect(await stopFocusClock('s1')).toMatchObject({ success: false })
    row = null
    expect(await stopFocusClock('s1')).toMatchObject({ success: false, error: 'Focus session not found' })
  })

  it('a refused write (zero rows) is a failure, not success', async () => {
    updateRows = []
    setNow(at(2))
    expect(await stopFocusClock('s1')).toMatchObject({ success: false })
  })
})
