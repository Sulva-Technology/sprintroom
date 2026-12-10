import { beforeEach, describe, expect, it, vi } from 'vitest'

const PROJECT = '00000000-0000-4000-8000-000000000001'
const VIEW = '00000000-0000-4000-8000-000000000002'

let mineRows: any[] = []
let inserted: any[] = []
let updated: any[] = []
let insertResult: { data: any; error: any } = { data: null, error: null }
let updateResult: { data: any; error: any } = { data: [], error: null }
let deleteResult: { data: any; error: any } = { data: [], error: null }
let listError: any = null
let signedIn = true

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'me' } : null } }) },
    from: (table: string) => {
      if (table !== 'saved_views') throw new Error(`unexpected table ${table}`)
      const q: any = {
        select: () => q,
        eq: () => q,
        then: (res: any) => res({ data: listError ? null : mineRows, error: listError }),
        insert: (payload: unknown) => {
          inserted.push(payload)
          return { select: () => ({ single: async () => insertResult }) }
        },
        update: (payload: unknown) => {
          updated.push(payload)
          const u: any = { eq: () => u, select: async () => updateResult }
          return u
        },
        delete: () => {
          const d: any = { eq: () => d, select: async () => deleteResult }
          return d
        },
      }
      return q
    },
  }),
}))

import { createSavedView, deleteSavedView, updateSavedView } from '@/app/actions/saved-views'
import { DEFAULT_VIEW_CONFIG } from '@/lib/tasks/saved-views'

const row = { id: VIEW, name: 'Overdue', shared: false, created_by: 'me', config: {} }

beforeEach(() => {
  mineRows = []
  inserted = []
  updated = []
  insertResult = { data: row, error: null }
  updateResult = { data: [row], error: null }
  deleteResult = { data: [{ id: VIEW }], error: null }
  listError = null
  signedIn = true
})

describe('createSavedView', () => {
  it('saves a sanitized config and never sends a workspace or author (the database derives them)', async () => {
    const res = await createSavedView(PROJECT, '  Overdue  ', { ...DEFAULT_VIEW_CONFIG, view: 'list' }, false)
    expect(res).toMatchObject({ success: true, view: { id: VIEW } })
    expect(inserted[0]).toEqual({
      project_id: PROJECT,
      name: 'Overdue',
      config: { ...DEFAULT_VIEW_CONFIG, view: 'list' },
      shared: false,
    })
    expect(inserted[0]).not.toHaveProperty('workspace_id')
    expect(inserted[0]).not.toHaveProperty('created_by')
  })

  it('sanitizes a hostile config before it is stored', async () => {
    await createSavedView(PROJECT, 'x', { view: 'evil', showSubtasks: 1, filters: { owner: { $ne: 1 } } } as any)
    expect(inserted[0].config).toEqual(DEFAULT_VIEW_CONFIG)
  })

  it.each([['not-a-uuid'], ['']])('rejects an invalid project id %p without touching the database', async (id) => {
    expect(await createSavedView(id, 'x', DEFAULT_VIEW_CONFIG)).toMatchObject({ success: false })
    expect(inserted).toHaveLength(0)
  })

  it('requires a name', async () => {
    const res = await createSavedView(PROJECT, '   ', DEFAULT_VIEW_CONFIG)
    expect(res).toMatchObject({ success: false, error: { message: 'Give the view a name' } })
    expect(inserted).toHaveLength(0)
  })

  it('refuses a duplicate name before the database does', async () => {
    mineRows = [{ id: 'a', name: 'overdue' }]
    const res = await createSavedView(PROJECT, 'Overdue', DEFAULT_VIEW_CONFIG)
    expect(res).toMatchObject({ success: false, error: { message: 'You already have a view with that name' } })
    expect(inserted).toHaveLength(0)
  })

  it('enforces the per-project cap', async () => {
    mineRows = Array.from({ length: 50 }, (_, i) => ({ id: `v${i}`, name: `v${i}` }))
    expect(await createSavedView(PROJECT, 'one more', DEFAULT_VIEW_CONFIG)).toMatchObject({ success: false })
    expect(inserted).toHaveLength(0)
  })

  it('reports a database refusal (e.g. sharing without edit rights) in plain words', async () => {
    insertResult = { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "saved_views"' } }
    const res = await createSavedView(PROJECT, 'Team view', DEFAULT_VIEW_CONFIG, true)
    expect(res).toEqual({ success: false, error: { message: 'You do not have permission to do that' } })
  })

  it('maps a race on the unique name index', async () => {
    insertResult = { data: null, error: { code: '23505', message: 'duplicate key' } }
    expect(await createSavedView(PROJECT, 'x', DEFAULT_VIEW_CONFIG)).toMatchObject({ error: { message: 'You already have a view with that name' } })
  })

  it('fails cleanly when signed out', async () => {
    signedIn = false
    expect(await createSavedView(PROJECT, 'x', DEFAULT_VIEW_CONFIG)).toMatchObject({ success: false })
    expect(inserted).toHaveLength(0)
  })

  it('does not swallow a failure to list existing views', async () => {
    listError = { code: '42P01', message: 'relation "saved_views" does not exist' }
    const res = await createSavedView(PROJECT, 'x', DEFAULT_VIEW_CONFIG)
    expect(res).toEqual({ success: false, error: { message: 'Could not save the view' } })
    expect(inserted).toHaveLength(0)
  })
})

describe('updateSavedView', () => {
  it('REGRESSION: RLS turns a forbidden update into zero rows; that must be a failure, not a silent success', async () => {
    updateResult = { data: [], error: null }
    const res = await updateSavedView(PROJECT, VIEW, { shared: true })
    expect(res).toMatchObject({ success: false, error: { message: expect.stringMatching(/Only the person who made this view or an admin/) } })
  })

  it('sends only what changed', async () => {
    await updateSavedView(PROJECT, VIEW, { shared: true })
    expect(updated[0]).toEqual({ shared: true })
  })

  it('sanitizes a replaced config', async () => {
    await updateSavedView(PROJECT, VIEW, { config: { view: 'nope' } as any })
    expect(updated[0]).toEqual({ config: DEFAULT_VIEW_CONFIG })
  })

  it('a rename may keep its own name but not take another of mine', async () => {
    mineRows = [{ id: VIEW, name: 'Overdue' }, { id: 'other', name: 'Mine' }]
    expect(await updateSavedView(PROJECT, VIEW, { name: 'overdue' })).toMatchObject({ success: true })
    expect(await updateSavedView(PROJECT, VIEW, { name: 'MINE' })).toMatchObject({ success: false })
  })

  it('rejects an empty patch and bad ids', async () => {
    expect(await updateSavedView(PROJECT, VIEW, {})).toMatchObject({ success: false })
    expect(await updateSavedView('bad', VIEW, { shared: true })).toMatchObject({ success: false })
    expect(updated).toHaveLength(0)
  })
})

describe('deleteSavedView', () => {
  it('succeeds when a row was deleted', async () => {
    expect(await deleteSavedView(PROJECT, VIEW)).toEqual({ success: true })
  })

  it('REGRESSION: zero rows deleted (someone else\'s private view) is reported, not claimed as success', async () => {
    deleteResult = { data: [], error: null }
    expect(await deleteSavedView(PROJECT, VIEW)).toMatchObject({ success: false })
  })

  it('reports a database error', async () => {
    deleteResult = { data: null, error: { code: 'XX000', message: 'boom' } }
    expect(await deleteSavedView(PROJECT, VIEW)).toEqual({ success: false, error: { message: 'Could not delete the view' } })
  })

  it('rejects bad ids', async () => {
    expect(await deleteSavedView('x', 'y')).toMatchObject({ success: false })
  })
})
