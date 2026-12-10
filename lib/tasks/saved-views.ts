import { TASK_PRIORITIES } from '@/lib/tasks/updatable-fields'
import { DEFAULT_BOARD_FILTERS, type BoardFilters } from '@/lib/tasks/board'
import { parseView, type TaskView } from '@/lib/tasks/views'

/**
 * Saved views: pure logic. A view is a layout + filters + whether subtasks are shown. Stored as loose JSON, so
 * everything read back goes through `sanitizeViewConfig` — a view saved last month may name a label that has since
 * been deleted, and a hand-edited row must never be able to put the board into a state the UI cannot represent.
 */

export type ViewConfig = {
  view: TaskView
  filters: BoardFilters
  showSubtasks: boolean
}

export const DEFAULT_VIEW_CONFIG: ViewConfig = { view: 'board', filters: DEFAULT_BOARD_FILTERS, showSubtasks: false }

export const MAX_VIEW_NAME = 60
export const MAX_VIEWS_PER_PROJECT = 50
const MAX_ID_LENGTH = 64
const DUE_VALUES: BoardFilters['due'][] = ['all', 'overdue', 'this-week', 'none']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A short plain string, else the fallback. Ids are opaque to us; we only bound what we accept. */
function pickString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : fallback
}

/** Anything -> a valid config. Unknown/garbage parts fall back to defaults; known-good parts are kept. */
export function sanitizeViewConfig(raw: unknown): ViewConfig {
  if (!isRecord(raw)) return DEFAULT_VIEW_CONFIG
  const f = isRecord(raw.filters) ? raw.filters : {}
  const priority = pickString(f.priority, 'all')
  return {
    view: parseView(raw.view),
    showSubtasks: raw.showSubtasks === true,
    filters: {
      owner: pickString(f.owner, 'all'),
      priority: priority === 'all' || (TASK_PRIORITIES as readonly string[]).includes(priority) ? priority : 'all',
      due: DUE_VALUES.includes(f.due as BoardFilters['due']) ? (f.due as BoardFilters['due']) : 'all',
      cycle: pickString(f.cycle, 'all'),
      label: pickString(f.label, 'all'),
    },
  }
}

export type KnownRefs = {
  owners: { id: string }[]
  cycles: { id: string }[]
  labels: { id: string }[]
}

export type ResolvedView = { config: ViewConfig; dropped: ('person' | 'cycle' | 'label')[] }

/**
 * Applying a view whose label/cycle/person no longer exists would filter the board to nothing with no visible
 * reason. Reset just that filter and say which ones were dropped, so the UI can tell the person.
 */
export function resolveViewConfig(raw: unknown, refs: KnownRefs): ResolvedView {
  const config = sanitizeViewConfig(raw)
  const dropped: ResolvedView['dropped'] = []
  const filters = { ...config.filters }

  if (!['all', 'me', 'unassigned'].includes(filters.owner) && !refs.owners.some((o) => o.id === filters.owner)) {
    filters.owner = 'all'
    dropped.push('person')
  }
  if (!['all', 'none'].includes(filters.cycle) && !refs.cycles.some((c) => c.id === filters.cycle)) {
    filters.cycle = 'all'
    dropped.push('cycle')
  }
  if (filters.label !== 'all' && !refs.labels.some((l) => l.id === filters.label)) {
    filters.label = 'all'
    dropped.push('label')
  }
  return { config: { ...config, filters }, dropped }
}

export function describeDropped(dropped: ResolvedView['dropped']): string | null {
  if (dropped.length === 0) return null
  const list = dropped.length === 1 ? dropped[0] : `${dropped.slice(0, -1).join(', ')} and ${dropped[dropped.length - 1]}`
  return `The ${list} in this view no longer exists, so that filter was reset.`
}

export function configsEqual(a: ViewConfig, b: ViewConfig): boolean {
  if (a.view !== b.view || a.showSubtasks !== b.showSubtasks) return false
  return (Object.keys(DEFAULT_BOARD_FILTERS) as (keyof BoardFilters)[]).every((k) => a.filters[k] === b.filters[k])
}

export type NamedView = { id: string; name: string; shared: boolean; created_by: string }

export type NameCheck = { ok: true; name: string } | { ok: false; error: string }

/** Names are unique per person per project, ignoring case and surrounding space (the DB index enforces the same). */
export function validateViewName(raw: string, mine: { id?: string; name: string }[], ignoreId?: string): NameCheck {
  const name = raw.replace(/\s+/g, ' ').trim()
  if (name.length === 0) return { ok: false, error: 'Give the view a name' }
  if (name.length > MAX_VIEW_NAME) return { ok: false, error: `Keep the name under ${MAX_VIEW_NAME + 1} characters` }
  const clash = mine.some((v) => v.id !== ignoreId && v.name.trim().toLowerCase() === name.toLowerCase())
  if (clash) return { ok: false, error: 'You already have a view with that name' }
  return { ok: true, name }
}

/** Mine first, then the team's, each alphabetical, so the list never reshuffles when something is saved. */
export function sortViews<T extends NamedView>(views: T[], userId: string): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
  const mine = views.filter((v) => v.created_by === userId).sort(byName)
  const others = views.filter((v) => v.created_by !== userId).sort(byName)
  return [...mine, ...others]
}

export function friendlyViewError(error: { code?: string; message?: string } | null | undefined, fallback = 'Could not save the view'): string {
  if (!error) return fallback
  if (error.code === '23505') return 'You already have a view with that name'
  if (error.code === '42501' || /row-level security/i.test(error.message ?? '')) return 'You do not have permission to do that'
  if (error.code === '23514') return 'That view could not be saved'
  return fallback
}
