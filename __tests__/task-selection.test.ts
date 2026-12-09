import { describe, expect, it } from 'vitest'
import { actionableIds, groupState, setGroupSelected, summarizeBulk, toggleSelected } from '@/lib/tasks/selection'

describe('toggleSelected', () => {
  it('adds and removes without mutating the input', () => {
    const a = new Set(['1'])
    const b = toggleSelected(a, '2')
    expect([...b].sort()).toEqual(['1', '2'])
    expect([...a]).toEqual(['1'])
    expect([...toggleSelected(b, '1')]).toEqual(['2'])
  })
})

describe('setGroupSelected / groupState', () => {
  it('selects and clears a group, leaving other selections alone', () => {
    const start = new Set(['x'])
    const on = setGroupSelected(start, ['a', 'b'], true)
    expect([...on].sort()).toEqual(['a', 'b', 'x'])
    expect([...setGroupSelected(on, ['a', 'b'], false)]).toEqual(['x'])
  })

  it('reports none / some / all', () => {
    expect(groupState(new Set(), ['a', 'b'])).toBe('none')
    expect(groupState(new Set(['a']), ['a', 'b'])).toBe('some')
    expect(groupState(new Set(['a', 'b', 'z']), ['a', 'b'])).toBe('all')
    expect(groupState(new Set(['a']), [])).toBe('none')
  })
})

describe('actionableIds', () => {
  it('ignores selected tasks that are filtered out of view', () => {
    const visible = [{ id: 'a' }, { id: 'b' }]
    expect(actionableIds(visible, new Set(['a', 'hidden']))).toEqual(['a'])
  })
})

describe('summarizeBulk', () => {
  it('reports full success', () => {
    expect(summarizeBulk('Updated', 3, 3)).toEqual({ ok: true, message: 'Updated 3 tasks' })
    expect(summarizeBulk('Deleted', 1, 1).message).toBe('Deleted 1 task')
  })
  it('reports a partial result honestly', () => {
    expect(summarizeBulk('Updated', 5, 3)).toEqual({ ok: true, message: 'Updated 3 of 5 tasks (2 not permitted)' })
  })
  it('reports a total refusal as a failure', () => {
    const r = summarizeBulk('Updated', 4, 0)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/permission/)
  })
})
