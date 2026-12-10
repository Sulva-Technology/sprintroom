import { describe, expect, it } from 'vitest'
import { DEFAULT_BOARD_FILTERS } from '@/lib/tasks/board'
import {
  DEFAULT_VIEW_CONFIG,
  MAX_VIEW_NAME,
  configsEqual,
  describeDropped,
  friendlyViewError,
  resolveViewConfig,
  sanitizeViewConfig,
  sortViews,
  validateViewName,
} from '@/lib/tasks/saved-views'

const refs = { owners: [{ id: 'u1' }], cycles: [{ id: 'c1' }], labels: [{ id: 'l1' }] }

describe('sanitizeViewConfig', () => {
  it('keeps a well-formed config as is', () => {
    const cfg = { view: 'table', showSubtasks: true, filters: { owner: 'me', priority: 'high', due: 'overdue', cycle: 'none', label: 'l1' } }
    expect(sanitizeViewConfig(cfg)).toEqual(cfg)
  })

  it.each([null, undefined, 'x', 42, [], true])('returns the default for non-object input %p', (raw) => {
    expect(sanitizeViewConfig(raw)).toEqual(DEFAULT_VIEW_CONFIG)
  })

  it('repairs only the bad parts and keeps the good ones', () => {
    const cfg = sanitizeViewConfig({
      view: 'kanban-3d',
      showSubtasks: 'yes',
      filters: { owner: 'u1', priority: 'extreme', due: 'tomorrow', cycle: 7, label: '' },
    })
    expect(cfg).toEqual({
      view: 'board',
      showSubtasks: false,
      filters: { ...DEFAULT_BOARD_FILTERS, owner: 'u1' },
    })
  })

  it('rejects absurdly long ids rather than carrying them into the UI', () => {
    expect(sanitizeViewConfig({ filters: { owner: 'x'.repeat(500) } }).filters.owner).toBe('all')
  })

  it('does not share state with the shared default (mutating a result is safe)', () => {
    const a = sanitizeViewConfig(null)
    const b = sanitizeViewConfig({ filters: { owner: 'me' } })
    expect(b.filters.owner).toBe('me')
    expect(a.filters.owner).toBe('all')
    expect(DEFAULT_BOARD_FILTERS.owner).toBe('all')
  })
})

describe('resolveViewConfig: references to things that no longer exist', () => {
  it('leaves valid references and the built-in values alone', () => {
    const r = resolveViewConfig({ filters: { owner: 'u1', cycle: 'c1', label: 'l1' } }, refs)
    expect(r.dropped).toEqual([])
    expect(r.config.filters).toMatchObject({ owner: 'u1', cycle: 'c1', label: 'l1' })
    expect(resolveViewConfig({ filters: { owner: 'unassigned', cycle: 'none' } }, refs).dropped).toEqual([])
  })

  it('REGRESSION: a deleted label would filter the board to nothing; it is reset and reported', () => {
    const r = resolveViewConfig({ view: 'list', filters: { label: 'gone' } }, refs)
    expect(r.config.filters.label).toBe('all')
    expect(r.config.view).toBe('list') // everything else survives
    expect(r.dropped).toEqual(['label'])
  })

  it('reports every dropped reference', () => {
    const r = resolveViewConfig({ filters: { owner: 'x', cycle: 'y', label: 'z' } }, refs)
    expect(r.dropped).toEqual(['person', 'cycle', 'label'])
    expect(r.config.filters).toEqual(DEFAULT_BOARD_FILTERS)
  })
})

describe('describeDropped', () => {
  it('is silent when nothing was dropped', () => expect(describeDropped([])).toBeNull())
  it('names one', () => expect(describeDropped(['label'])).toBe('The label in this view no longer exists, so that filter was reset.'))
  it('joins several', () => expect(describeDropped(['person', 'cycle', 'label'])).toContain('person, cycle and label'))
})

describe('configsEqual (drives the "Unsaved changes" badge)', () => {
  it('is true for identical content in different objects', () => {
    expect(configsEqual(sanitizeViewConfig({ view: 'list' }), sanitizeViewConfig({ view: 'list' }))).toBe(true)
  })
  it.each([
    ['layout', { view: 'table' }],
    ['subtasks', { showSubtasks: true }],
    ['a filter', { filters: { priority: 'high' } }],
  ])('notices a change in %s', (_label, patch) => {
    expect(configsEqual(DEFAULT_VIEW_CONFIG, sanitizeViewConfig({ ...patch }))).toBe(false)
  })
})

describe('validateViewName', () => {
  it('trims and collapses whitespace', () => {
    expect(validateViewName('  My   week  ', [])).toEqual({ ok: true, name: 'My week' })
  })
  it('rejects blank', () => expect(validateViewName('   ', [])).toMatchObject({ ok: false }))
  it('rejects over-long names but accepts exactly the limit', () => {
    expect(validateViewName('x'.repeat(MAX_VIEW_NAME), [])).toMatchObject({ ok: true })
    expect(validateViewName('x'.repeat(MAX_VIEW_NAME + 1), [])).toMatchObject({ ok: false })
  })
  it('rejects a clash ignoring case and spacing, but not with itself on rename', () => {
    const mine = [{ id: 'a', name: 'Overdue' }, { id: 'b', name: 'Mine' }]
    expect(validateViewName('  overdue ', mine)).toMatchObject({ ok: false })
    expect(validateViewName('OVERDUE', mine, 'a')).toMatchObject({ ok: true })
  })
})

describe('sortViews', () => {
  const v = (id: string, name: string, by: string) => ({ id, name, shared: by !== 'me', created_by: by })
  it('lists mine first then the team, each alphabetical with natural number order', () => {
    const out = sortViews([v('1', 'zeta', 'me'), v('2', 'Alpha', 'bob'), v('3', 'v10', 'me'), v('4', 'v2', 'me'), v('5', 'beta', 'bob')], 'me')
    expect(out.map((x) => x.name)).toEqual(['v2', 'v10', 'zeta', 'Alpha', 'beta'])
  })
  it('does not mutate its input', () => {
    const input = [v('1', 'b', 'me'), v('2', 'a', 'me')]
    sortViews(input, 'me')
    expect(input.map((x) => x.id)).toEqual(['1', '2'])
  })
})

describe('friendlyViewError', () => {
  it('maps a duplicate name', () => expect(friendlyViewError({ code: '23505' })).toMatch(/already have a view/))
  it('maps a row-level-security refusal', () => expect(friendlyViewError({ message: 'new row violates row-level security policy' })).toMatch(/permission/))
  it('never leaks raw database text', () => expect(friendlyViewError({ code: 'XX000', message: 'relation "secret" does not exist' })).toBe('Could not save the view'))
})
