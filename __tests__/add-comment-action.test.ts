import { beforeEach, describe, expect, it, vi } from 'vitest'

let task: { workspace_id: string; project_id: string } | null
let insertError: { message: string } | null
let inserted: any[]
let signedIn: boolean

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'u1' } : null } }) },
    from: (table: string) => {
      if (table === 'tasks') return { select: () => ({ eq: () => ({ single: async () => ({ data: task }) }) }) }
      return {
        insert: async (row: unknown) => {
          inserted.push(row)
          return { error: insertError }
        },
      }
    },
  }),
}))

import { addComment } from '@/app/actions/task-details'

beforeEach(() => {
  task = { workspace_id: 'w1', project_id: 'p1' }
  insertError = null
  inserted = []
  signedIn = true
})

describe('addComment', () => {
  it('stores the trimmed content (mention tokens included) with the task\'s own workspace and project', async () => {
    const token = '@[Ann](user:11111111-1111-4111-8111-111111111111)'
    expect(await addComment('t1', `  hi ${token}  `, 'p-from-client')).toEqual({ success: true })
    expect(inserted[0]).toEqual({ task_id: 't1', workspace_id: 'w1', project_id: 'p1', user_id: 'u1', content: `hi ${token}` })
  })

  it.each([['', 'empty'], ['   \n ', 'blank']])('refuses %s content without touching the database', async (content) => {
    expect(await addComment('t1', content, 'p1')).toMatchObject({ error: expect.any(String) })
    expect(inserted).toHaveLength(0)
  })

  it('refuses over-long content', async () => {
    expect(await addComment('t1', 'x'.repeat(4001), 'p1')).toMatchObject({ error: expect.stringMatching(/4000/) })
    expect(inserted).toHaveLength(0)
  })

  it('REGRESSION: a task the caller cannot see is reported as such (it used to insert a comment with no workspace)', async () => {
    task = null
    expect(await addComment('t1', 'hi', 'p1')).toEqual({ error: 'Task not found' })
    expect(inserted).toHaveLength(0)
  })

  it('does not leak raw database text to the person', async () => {
    insertError = { message: 'new row violates row-level security policy for table "task_comments"' }
    expect(await addComment('t1', 'hi', 'p1')).toEqual({ error: 'Could not post the comment' })
  })

  it('requires a signed-in user', async () => {
    signedIn = false
    expect(await addComment('t1', 'hi', 'p1')).toEqual({ error: 'Not authenticated' })
    expect(inserted).toHaveLength(0)
  })

  it('survives a non-string payload from a hostile client', async () => {
    expect(await addComment('t1', { $ne: 1 } as unknown as string, 'p1')).toMatchObject({ error: expect.any(String) })
  })
})
