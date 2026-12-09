/** What a duplicated task keeps and what it deliberately starts fresh. Pure, so the rules are testable without a database. */

export const MAX_TITLE = 200
const PREFIX = 'Copy of '

export type SourceTask = {
  title: string
  description?: string | null
  priority?: string | null
  deadline?: string | null
  owner_id?: string | null
  estimate_pomodoros?: number | null
  project_id: string
  parent_id?: string | null
}

export type TaskInsert = {
  project_id: string
  parent_id?: string
  title: string
  description?: string
  priority: string
  status: 'backlog'
  deadline?: string
  owner_id?: string
  estimate_pomodoros?: number
}

/** "Copy of X", cut to the title limit without leaving the prefix alone, and never stacking "Copy of Copy of". */
export function copyTitle(title: string): string {
  const base = title.trim().startsWith(PREFIX) ? title.trim() : PREFIX + title.trim()
  return base.length <= MAX_TITLE ? base : base.slice(0, MAX_TITLE - 1).trimEnd() + '…'
}

/**
 * The copy starts in 'backlog' with none of the source's progress or history: no status, blocked reason,
 * cycle, carry-over count, comments, time or focus sessions. It keeps what describes the work (title,
 * description, priority, due date, assignee, estimate) and stays under the same parent. id, created_by and
 * workspace_id are never sent: the database assigns them (CLAUDE.md: workspace_id comes from a trigger).
 */
export function buildDuplicate(source: SourceTask): TaskInsert {
  const copy: TaskInsert = {
    project_id: source.project_id,
    title: copyTitle(source.title),
    priority: source.priority || 'medium',
    status: 'backlog',
  }
  if (source.parent_id) copy.parent_id = source.parent_id
  if (source.description) copy.description = source.description
  if (source.deadline) copy.deadline = source.deadline
  if (source.owner_id) copy.owner_id = source.owner_id
  if (source.estimate_pomodoros && source.estimate_pomodoros > 0) copy.estimate_pomodoros = source.estimate_pomodoros
  return copy
}

/**
 * Subtasks are copied only when duplicating a TOP-LEVEL task (a subtask has none, and the database caps depth at
 * one level). Each copy keeps its title and starts in backlog, unfinished, under the new parent.
 */
export function buildSubtaskCopies(source: Pick<SourceTask, 'parent_id'>, children: { title: string }[], newParentId: string, projectId: string): TaskInsert[] {
  if (source.parent_id) return []
  return children.map((c) => ({ project_id: projectId, parent_id: newParentId, title: c.title.slice(0, MAX_TITLE), priority: 'medium', status: 'backlog' as const }))
}
