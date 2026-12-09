/**
 * Pure helpers for subtasks and dependencies.
 *
 * The database is the authority (triggers in 20261209100000_subtasks_dependencies.sql,
 * exercised by __tests__/rls/sql/subtasks-dependencies.sql). Everything here is for
 * display and for not offering the user choices the database would reject.
 */

export type HierarchyTask = { id: string; status: string; parent_id?: string | null }
export type DependencyEdge = { task_id: string; depends_on_id: string }

/**
 * Hide subtasks whose parent is present in the list. A subtask whose parent is NOT
 * in the list (filtered out upstream, or in another project's view) stays visible
 * so a task can never silently disappear.
 */
export function topLevelTasks<T extends HierarchyTask>(tasks: T[]): T[] {
  const ids = new Set(tasks.map((t) => t.id))
  return tasks.filter((t) => !t.parent_id || !ids.has(t.parent_id))
}

export type SubtaskProgress = { done: number; total: number }

export function subtaskProgress<T extends HierarchyTask>(tasks: T[]): Map<string, SubtaskProgress> {
  const out = new Map<string, SubtaskProgress>()
  for (const t of tasks) {
    if (!t.parent_id) continue
    const p = out.get(t.parent_id) ?? { done: 0, total: 0 }
    p.total += 1
    if (t.status === 'done') p.done += 1
    out.set(t.parent_id, p)
  }
  return out
}

/**
 * For each task: how many of its prerequisites are not done yet. `externalStatus`
 * supplies statuses for prerequisites that live outside `tasks` (another project).
 * A prerequisite whose status is unknown counts as unfinished — failing safe means
 * showing "blocked" rather than letting someone start work that cannot start.
 */
export function openPrerequisiteCounts<T extends HierarchyTask>(
  tasks: T[],
  edges: DependencyEdge[],
  externalStatus: Record<string, string> = {}
): Map<string, number> {
  const status = new Map<string, string>(Object.entries(externalStatus))
  for (const t of tasks) status.set(t.id, t.status)

  const out = new Map<string, number>()
  for (const e of edges) {
    if (status.get(e.depends_on_id) === 'done') continue
    out.set(e.task_id, (out.get(e.task_id) ?? 0) + 1)
  }
  return out
}

/** Would adding "taskId is blocked by dependsOnId" close a loop? Mirrors the DB trigger. */
export function wouldCreateCycle(edges: DependencyEdge[], taskId: string, dependsOnId: string): boolean {
  if (taskId === dependsOnId) return true
  const next = new Map<string, string[]>()
  for (const e of edges) {
    const list = next.get(e.task_id)
    if (list) list.push(e.depends_on_id)
    else next.set(e.task_id, [e.depends_on_id])
  }
  // Walk "depends on" edges from the prerequisite; reaching taskId means a loop.
  const seen = new Set<string>()
  const stack = [dependsOnId]
  while (stack.length) {
    const id = stack.pop()!
    if (id === taskId) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const dep of next.get(id) ?? []) stack.push(dep)
  }
  return false
}

/** Tasks that may be offered as a new prerequisite for `taskId`: not itself, not already linked, not loop-forming. */
export function candidatePrerequisites<T extends HierarchyTask>(tasks: T[], edges: DependencyEdge[], taskId: string): T[] {
  const existing = new Set(edges.filter((e) => e.task_id === taskId).map((e) => e.depends_on_id))
  return tasks.filter((t) => t.id !== taskId && !existing.has(t.id) && !wouldCreateCycle(edges, taskId, t.id))
}

/** Work that cannot be finished/started until `taskId` is done (its direct dependents). */
export function dependentsOf(edges: DependencyEdge[], taskId: string): string[] {
  return edges.filter((e) => e.depends_on_id === taskId).map((e) => e.task_id)
}
