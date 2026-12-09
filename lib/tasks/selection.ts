/** Multi-select state for the list/table views. Pure so it can be tested without a DOM. */

export function toggleSelected(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/** Select (or deselect) a whole group of ids, leaving selections outside the group alone. */
export function setGroupSelected(selected: ReadonlySet<string>, ids: string[], checked: boolean): Set<string> {
  const next = new Set(selected)
  for (const id of ids) {
    if (checked) next.add(id)
    else next.delete(id)
  }
  return next
}

export type GroupState = 'none' | 'some' | 'all'

export function groupState(selected: ReadonlySet<string>, ids: string[]): GroupState {
  if (ids.length === 0) return 'none'
  const n = ids.filter((id) => selected.has(id)).length
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some'
}

/**
 * What a bulk action acts on: the selected tasks that are currently visible. A task
 * selected and then filtered out must NOT be changed by an action the user cannot see
 * the target of.
 */
export function actionableIds<T extends { id: string }>(visible: T[], selected: ReadonlySet<string>): string[] {
  return visible.filter((t) => selected.has(t.id)).map((t) => t.id)
}

/** Honest wording for a bulk result — RLS can silently skip rows, so say so. */
export function summarizeBulk(verb: string, requested: number, changed: number): { ok: boolean; message: string } {
  if (changed === requested) return { ok: true, message: `${verb} ${changed} task${changed === 1 ? '' : 's'}` }
  if (changed === 0) return { ok: false, message: `Nothing was ${verb.toLowerCase()} — you may not have permission` }
  return { ok: true, message: `${verb} ${changed} of ${requested} tasks (${requested - changed} not permitted)` }
}
