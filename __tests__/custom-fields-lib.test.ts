import { describe, expect, it } from 'vitest'
import { formatFieldValue, friendlyFieldError, isRealDate, parseFieldInput, parseOptions, validateFieldName, validateFieldValue } from '@/lib/tasks/custom-fields'

const dd = { field_type: 'dropdown' as const, options: ['Lead', 'Won'] }

describe('isRealDate', () => {
  it.each(['2026-12-24', '2028-02-29', '2000-02-29'])('accepts %s', (d) => expect(isRealDate(d)).toBe(true))
  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-12-32', '12/24/2026', '2026-12-4', '', '1900-02-29'])('rejects %s', (d) => expect(isRealDate(d)).toBe(false))
})

describe('validateFieldValue mirrors the database trigger', () => {
  it('text: 1..500 chars strings only', () => {
    expect(validateFieldValue({ field_type: 'text', options: [] }, 'Acme')).toEqual({ ok: true, value: 'Acme' })
    for (const bad of ['', 'x'.repeat(501), 5, true, null]) expect(validateFieldValue({ field_type: 'text', options: [] }, bad).ok).toBe(false)
    expect(validateFieldValue({ field_type: 'text', options: [] }, 'x'.repeat(500)).ok).toBe(true)
  })
  it('number: finite numbers only', () => {
    expect(validateFieldValue({ field_type: 'number', options: [] }, 12.5)).toEqual({ ok: true, value: 12.5 })
    expect(validateFieldValue({ field_type: 'number', options: [] }, 0).ok).toBe(true)
    for (const bad of ['12', Number.NaN, Infinity, null]) expect(validateFieldValue({ field_type: 'number', options: [] }, bad).ok).toBe(false)
  })
  it('dropdown: exact option only (case matters)', () => {
    expect(validateFieldValue(dd, 'Won').ok).toBe(true)
    for (const bad of ['won', 'Lost', '', 1]) expect(validateFieldValue(dd, bad).ok).toBe(false)
  })
  it('checkbox: booleans only, false is a valid value', () => {
    expect(validateFieldValue({ field_type: 'checkbox', options: [] }, false)).toEqual({ ok: true, value: false })
    for (const bad of ['true', 1, null]) expect(validateFieldValue({ field_type: 'checkbox', options: [] }, bad).ok).toBe(false)
  })
  it('date: real calendar dates', () => {
    expect(validateFieldValue({ field_type: 'date', options: [] }, '2028-02-29').ok).toBe(true)
    expect(validateFieldValue({ field_type: 'date', options: [] }, '2026-02-30')).toEqual({ ok: false, error: 'Date must be a real calendar date' })
    expect(validateFieldValue({ field_type: 'date', options: [] }, '12/24/2026')).toEqual({ ok: false, error: 'Date must be YYYY-MM-DD' })
  })
})

describe('parseFieldInput', () => {
  it('empty means "clear"', () => {
    for (const t of ['text', 'number', 'dropdown', 'date'] as const) expect(parseFieldInput(t, '   ')).toBeNull()
  })
  it('numbers: plain decimals only; everything else is NaN so validation rejects it', () => {
    expect(parseFieldInput('number', ' 12.5 ')).toBe(12.5)
    expect(parseFieldInput('number', '-3')).toBe(-3)
    expect(parseFieldInput('number', '0')).toBe(0) // zero is a value, not "empty"
    for (const bad of ['12abc', '0x10', '1e3', '1,5', '.5', 'NaN']) expect(parseFieldInput('number', bad)).toBeNaN()
  })
  it('text is trimmed', () => expect(parseFieldInput('text', '  hi  ')).toBe('hi'))
})

describe('parseOptions', () => {
  it('splits on commas and newlines, trims, drops blanks', () => {
    expect(parseOptions('Lead, Won\nLost,,  ')).toEqual({ ok: true, options: ['Lead', 'Won', 'Lost'] })
  })
  it.each([
    ['', /at least one/], ['a, A', /more than once/], [Array.from({ length: 26 }, (_, i) => `o${i}`).join(','), /At most 25/], ['x'.repeat(51), /50 characters/],
  ])('rejects %j', (raw, msg) => {
    const r = parseOptions(raw)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(msg)
  })
})

describe('validateFieldName', () => {
  const existing = [{ name: 'Customer' }]
  it('trims and accepts', () => expect(validateFieldName('  Budget ', existing)).toEqual({ ok: true, name: 'Budget' }))
  it('rejects blank, too long, and case-insensitive duplicates', () => {
    expect(validateFieldName('  ', existing).ok).toBe(false)
    expect(validateFieldName('x'.repeat(61), existing).ok).toBe(false)
    expect(validateFieldName(' customer', existing)).toEqual({ ok: false, error: 'A field with that name already exists' })
  })
})

describe('formatFieldValue / friendlyFieldError', () => {
  it('formats', () => {
    expect(formatFieldValue({ field_type: 'checkbox' }, true)).toBe('Yes')
    expect(formatFieldValue({ field_type: 'checkbox' }, false)).toBe('No')
    expect(formatFieldValue({ field_type: 'number' }, 0)).toBe('0')
    expect(formatFieldValue({ field_type: 'text' }, null)).toBe('')
  })
  it('passes our trigger messages through, maps RLS/unique, hides the rest', () => {
    expect(friendlyFieldError({ message: 'Value must be one of the field\'s options' })).toBe("Value must be one of the field's options")
    expect(friendlyFieldError({ code: '23505', message: 'duplicate key value violates unique constraint "custom_fields_workspace_name_idx"' })).toBe('A field with that name already exists')
    expect(friendlyFieldError({ code: '42501', message: 'x' })).toBe('You do not have permission to do that')
    expect(friendlyFieldError({ message: 'connection to 10.0.0.1 refused' })).toBe('Something went wrong. Please try again.')
  })
})
