/** Custom field rules. The database trigger (20261209120000_custom_fields.sql) is the authority; this mirrors it for friendly messages. */

export const FIELD_TYPES = ['text', 'number', 'dropdown', 'checkbox', 'date'] as const
export type FieldType = (typeof FIELD_TYPES)[number]
export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: 'Text', number: 'Number', dropdown: 'Dropdown', checkbox: 'Checkbox', date: 'Date' }

export type FieldDef = { id: string; name: string; field_type: FieldType; options: string[] }
export type FieldValue = string | number | boolean
export type Validation = { ok: true; value: FieldValue } | { ok: false; error: string }

export const MAX_NAME = 60
export const MAX_OPTIONS = 25
export const MAX_OPTION = 50
export const MAX_TEXT = 500

/** A real calendar date in YYYY-MM-DD (rejects 2026-02-30 and 2027-02-29, accepts 2028-02-29). */
export function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export function validateFieldValue(def: Pick<FieldDef, 'field_type' | 'options'>, value: unknown): Validation {
  switch (def.field_type) {
    case 'text':
      if (typeof value !== 'string' || value.length < 1 || value.length > MAX_TEXT) return { ok: false, error: `Text must be 1 to ${MAX_TEXT} characters` }
      return { ok: true, value }
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, error: 'Value must be a number' }
      return { ok: true, value }
    case 'dropdown':
      if (typeof value !== 'string' || !def.options.includes(value)) return { ok: false, error: "Value must be one of the field's options" }
      return { ok: true, value }
    case 'checkbox':
      if (typeof value !== 'boolean') return { ok: false, error: 'Value must be true or false' }
      return { ok: true, value }
    case 'date':
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: 'Date must be YYYY-MM-DD' }
      if (!isRealDate(value)) return { ok: false, error: 'Date must be a real calendar date' }
      return { ok: true, value }
    default:
      return { ok: false, error: 'Unknown field type' }
  }
}

/**
 * Turn what a person typed into a value to store. Empty input means "clear" (null). Unparseable numbers come back
 * as NaN so the caller's validateFieldValue rejects them with a message, rather than this guessing a value.
 */
export function parseFieldInput(type: FieldType, input: string): FieldValue | null {
  const trimmed = input.trim()
  if (trimmed === '') return null
  if (type === 'number') {
    // Number('') is 0 and Number('1e3') is 1000; accept plain decimals only so "12abc" and "0x10" stay invalid.
    return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN
  }
  return type === 'text' ? input.trim() : trimmed
}

export function formatFieldValue(def: Pick<FieldDef, 'field_type'>, value: unknown): string {
  if (value === null || value === undefined) return ''
  if (def.field_type === 'checkbox') return value === true ? 'Yes' : 'No'
  return String(value)
}

/** "Lead, Won\nLost" -> ["Lead","Won","Lost"], or the reason it is not acceptable. */
export function parseOptions(raw: string): { ok: true; options: string[] } | { ok: false; error: string } {
  const options = raw.split(/[,\n]/).map((o) => o.trim()).filter(Boolean)
  if (options.length === 0) return { ok: false, error: 'Add at least one option' }
  if (options.length > MAX_OPTIONS) return { ok: false, error: `At most ${MAX_OPTIONS} options` }
  if (options.some((o) => o.length > MAX_OPTION)) return { ok: false, error: `Options can be at most ${MAX_OPTION} characters` }
  const seen = new Set<string>()
  for (const o of options) {
    const key = o.toLowerCase()
    if (seen.has(key)) return { ok: false, error: `"${o}" appears more than once` }
    seen.add(key)
  }
  return { ok: true, options }
}

export function validateFieldName(name: string, existing: Pick<FieldDef, 'name'>[]): { ok: true; name: string } | { ok: false; error: string } {
  const trimmed = name.trim()
  if (!trimmed) return { ok: false, error: 'Give the field a name' }
  if (trimmed.length > MAX_NAME) return { ok: false, error: `Name can be at most ${MAX_NAME} characters` }
  if (existing.some((f) => f.name.trim().toLowerCase() === trimmed.toLowerCase())) return { ok: false, error: 'A field with that name already exists' }
  return { ok: true, name: trimmed }
}

export function friendlyFieldError(error: { code?: string | null; message?: string | null } | null | undefined): string {
  if (!error) return 'Something went wrong'
  const m = error.message ?? ''
  if (error.code === '23505' || /duplicate key|unique/i.test(m)) return 'A field with that name already exists'
  if (error.code === '42501' || /row-level security/i.test(m)) return 'You do not have permission to do that'
  const ours = [
    "A field's type cannot be changed", 'A dropdown needs at least one option', 'Dropdown options must be 1 to 50 characters', 'Dropdown options must be unique',
    'Only dropdown fields have options', 'Text must be 1 to 500 characters', 'Value must be a number', "Value must be one of the field's options",
    'Value must be true or false', 'Date must be YYYY-MM-DD', 'Date must be a real calendar date', 'Field and task must be in the same workspace', 'Field not found', 'Task not found',
  ]
  const hit = ours.find((o) => m.includes(o))
  if (hit) return hit
  if (/custom_fields_name_length/.test(m)) return `Name must be 1 to ${MAX_NAME} characters`
  if (/custom_fields_options_array/.test(m)) return `At most ${MAX_OPTIONS} options`
  return 'Something went wrong. Please try again.'
}
