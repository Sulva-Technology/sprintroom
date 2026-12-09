import { beforeEach, describe, expect, it, vi } from 'vitest'

const P = '22222222-2222-4222-8222-222222222222'
const T = '11111111-1111-4111-8111-111111111111'
const F = '66666666-6666-4666-8666-666666666666'
const W = '33333333-3333-4333-8333-333333333333'

const log: { table: string; op: string; payload?: unknown; opts?: unknown }[] = []
let s: any

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      let op = 'select'
      const q: any = {
        select: () => (op === 'select' ? q : Promise.resolve({ data: s.returned, error: s.dbError })),
        eq: () => q,
        maybeSingle: async () => ({ data: table === 'projects' ? s.project : s.field, error: null }),
        insert: async (payload: unknown) => { log.push({ table, op: 'insert', payload }); return { error: s.dbError } },
        upsert: (payload: unknown, opts: unknown) => { op = 'upsert'; log.push({ table, op: 'upsert', payload, opts }); return q },
        delete: () => { op = 'delete'; log.push({ table, op: 'delete' }); return q },
        then: (res: (v: unknown) => unknown) => res({ data: s.existing, error: s.dbError }),
      }
      return q
    },
  }),
}))

import { createCustomField, deleteCustomField, setCustomValue } from '@/app/actions/custom-fields'

beforeEach(() => {
  log.length = 0
  s = { project: { workspace_id: W }, existing: [{ name: 'Customer' }], field: { id: F, name: 'Stage', field_type: 'dropdown', options: ['Lead', 'Won'] }, returned: [{ task_id: T }], dbError: null }
})

describe('createCustomField', () => {
  it('reads the workspace from the project (never from the client) and inserts a trimmed name', async () => {
    expect(await createCustomField(P, '  Budget ', 'number')).toEqual({ success: true })
    expect(log[0]).toEqual({ table: 'custom_fields', op: 'insert', payload: { workspace_id: W, name: 'Budget', field_type: 'number', options: [] } })
  })
  it('parses dropdown options', async () => {
    await createCustomField(P, 'Stage', 'dropdown', 'Lead, Won\nLost')
    expect((log[0].payload as any).options).toEqual(['Lead', 'Won', 'Lost'])
  })
  it('rejects duplicates, empty dropdowns, bad types and a missing project before inserting', async () => {
    expect(await createCustomField(P, 'customer', 'text')).toMatchObject({ success: false, error: { message: 'A field with that name already exists' } })
    expect(await createCustomField(P, 'Stage', 'dropdown', '  ')).toMatchObject({ success: false, error: { message: 'Add at least one option' } })
    expect((await createCustomField(P, 'X', 'rainbow' as any)).success).toBe(false)
    s.project = null
    expect(await createCustomField(P, 'Y', 'text')).toMatchObject({ success: false, error: { message: 'Project not found' } })
    expect(log).toHaveLength(0)
  })
  it('maps an RLS refusal (non-admin)', async () => {
    s.dbError = { code: '42501', message: 'new row violates row-level security policy' }
    expect(await createCustomField(P, 'Budget', 'number')).toMatchObject({ success: false, error: { message: 'You do not have permission to do that' } })
  })
})

describe('deleteCustomField', () => {
  it('deletes', async () => expect(await deleteCustomField(P, F)).toEqual({ success: true }))
  it('zero rows (RLS: not an admin) is a failure, not success', async () => {
    s.returned = []
    expect(await deleteCustomField(P, F)).toEqual({ success: false, error: { message: 'Only workspace admins can delete fields' } })
  })
})

describe('setCustomValue', () => {
  it('upserts on (task, field) and validates against the field definition first', async () => {
    expect(await setCustomValue(P, T, F, 'Won')).toEqual({ success: true })
    expect(log[0]).toMatchObject({ table: 'task_custom_values', op: 'upsert', payload: { task_id: T, field_id: F, value: 'Won' }, opts: { onConflict: 'task_id,field_id' } })
  })
  it('never sends workspace_id (trigger-derived)', async () => {
    await setCustomValue(P, T, F, 'Won')
    expect(Object.keys(log[0].payload as object)).not.toContain('workspace_id')
  })
  it('rejects a value the field does not allow, before touching the table', async () => {
    expect(await setCustomValue(P, T, F, 'Maybe')).toEqual({ success: false, error: { message: "Value must be one of the field's options" } })
    expect(log).toHaveLength(0)
  })
  it('null clears by deleting, and tolerates there being nothing to delete', async () => {
    s.returned = []
    expect(await setCustomValue(P, T, F, null)).toEqual({ success: true })
    expect(log[0]).toMatchObject({ table: 'task_custom_values', op: 'delete' })
  })
  it('a returned-nothing upsert is a permission failure, not success', async () => {
    s.returned = []
    expect(await setCustomValue(P, T, F, 'Won')).toEqual({ success: false, error: { message: 'You do not have permission to change this' } })
  })
  it('unknown field, bad ids', async () => {
    s.field = null
    expect(await setCustomValue(P, T, F, 'x')).toMatchObject({ success: false, error: { message: 'Field not found' } })
    expect((await setCustomValue(P, 'nope', F, 'x')).success).toBe(false)
  })
})
