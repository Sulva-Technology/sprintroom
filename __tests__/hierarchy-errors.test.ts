import { describe, expect, it } from 'vitest'
import { friendlyHierarchyError } from '@/lib/tasks/hierarchy-errors'

describe('friendlyHierarchyError', () => {
  it('passes through the messages our own triggers raise', () => {
    expect(friendlyHierarchyError({ code: '23514', message: 'This dependency would create a loop' })).toBe('This dependency would create a loop')
    expect(friendlyHierarchyError({ code: '23514', message: 'Subtasks cannot have their own subtasks' })).toBe('Subtasks cannot have their own subtasks')
    expect(friendlyHierarchyError({ message: 'A task cannot depend on itself' })).toBe('A task cannot depend on itself')
  })

  it('explains a duplicate edge', () => {
    expect(friendlyHierarchyError({ code: '23505', message: 'duplicate key value violates unique constraint "task_dependencies_unique"' })).toBe('That dependency already exists')
  })

  it('explains an RLS denial without leaking policy names', () => {
    const msg = friendlyHierarchyError({ code: '42501', message: 'new row violates row-level security policy for table "task_dependencies"' })
    expect(msg).toBe('You do not have permission to change this')
    expect(msg).not.toMatch(/task_dependencies|policy/)
  })

  it('hides unknown database errors behind a generic message', () => {
    const msg = friendlyHierarchyError({ code: 'XX000', message: 'relation "secret_table" exploded' })
    expect(msg).toBe('Something went wrong. Please try again.')
    expect(msg).not.toMatch(/secret_table/)
  })

  it('copes with a missing error', () => {
    expect(friendlyHierarchyError(null)).toBe('Something went wrong')
  })
})
