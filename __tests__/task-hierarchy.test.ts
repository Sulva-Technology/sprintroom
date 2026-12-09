import { describe, expect, it } from 'vitest'
import {
  candidatePrerequisites,
  dependentsOf,
  openPrerequisiteCounts,
  subtaskProgress,
  topLevelTasks,
  wouldCreateCycle,
  type HierarchyTask,
} from '@/lib/tasks/hierarchy'

const t = (id: string, status = 'backlog', parent_id: string | null = null): HierarchyTask => ({ id, status, parent_id })
const e = (task_id: string, depends_on_id: string) => ({ task_id, depends_on_id })

describe('topLevelTasks', () => {
  it('hides a subtask when its parent is in the list', () => {
    expect(topLevelTasks([t('p'), t('s1', 'backlog', 'p'), t('q')]).map((x) => x.id)).toEqual(['p', 'q'])
  })

  it('keeps a subtask whose parent is not in the list, so nothing silently vanishes', () => {
    expect(topLevelTasks([t('s1', 'backlog', 'gone')]).map((x) => x.id)).toEqual(['s1'])
  })
})

describe('subtaskProgress', () => {
  it('counts done vs total per parent', () => {
    const p = subtaskProgress([t('p'), t('a', 'done', 'p'), t('b', 'doing', 'p'), t('c', 'done', 'p'), t('x', 'done', 'other')])
    expect(p.get('p')).toEqual({ done: 2, total: 3 })
    expect(p.get('other')).toEqual({ done: 1, total: 1 })
    expect(p.has('a')).toBe(false)
  })

  it('has no entry for a task without subtasks', () => {
    expect(subtaskProgress([t('p')]).size).toBe(0)
  })
})

describe('openPrerequisiteCounts', () => {
  it('counts only prerequisites that are not done', () => {
    const tasks = [t('a'), t('b', 'done'), t('c', 'doing')]
    const counts = openPrerequisiteCounts(tasks, [e('a', 'b'), e('a', 'c')])
    expect(counts.get('a')).toBe(1) // b is done, c is not
  })

  it('is absent (not zero) once every prerequisite is done', () => {
    expect(openPrerequisiteCounts([t('a'), t('b', 'done')], [e('a', 'b')]).has('a')).toBe(false)
  })

  it('uses external statuses for prerequisites outside the list', () => {
    const tasks = [t('a')]
    expect(openPrerequisiteCounts(tasks, [e('a', 'far')], { far: 'done' }).has('a')).toBe(false)
    expect(openPrerequisiteCounts(tasks, [e('a', 'far')], { far: 'doing' }).get('a')).toBe(1)
  })

  it('treats an unknown prerequisite as unfinished (fails safe)', () => {
    expect(openPrerequisiteCounts([t('a')], [e('a', 'mystery')]).get('a')).toBe(1)
  })

  it('reflects a status change immediately (derived, not stored)', () => {
    const edges = [e('a', 'b')]
    expect(openPrerequisiteCounts([t('a'), t('b', 'doing')], edges).get('a')).toBe(1)
    expect(openPrerequisiteCounts([t('a'), t('b', 'done')], edges).has('a')).toBe(false)
  })
})

describe('wouldCreateCycle', () => {
  it('rejects a self-dependency', () => {
    expect(wouldCreateCycle([], 'a', 'a')).toBe(true)
  })

  it('rejects a direct loop', () => {
    expect(wouldCreateCycle([e('a', 'b')], 'b', 'a')).toBe(true)
  })

  it('rejects a transitive loop', () => {
    // a→b, b→c exist; making c depend on a closes a→b→c→a
    expect(wouldCreateCycle([e('a', 'b'), e('b', 'c')], 'c', 'a')).toBe(true)
  })

  it('allows a diamond', () => {
    const edges = [e('a', 'b'), e('a', 'c'), e('b', 'd')]
    expect(wouldCreateCycle(edges, 'c', 'd')).toBe(false)
  })

  it('allows an unrelated edge and does not hang on an existing loop in the data', () => {
    expect(wouldCreateCycle([e('x', 'y'), e('y', 'x')], 'a', 'b')).toBe(false) // dirty data elsewhere
    expect(wouldCreateCycle([e('x', 'y'), e('y', 'x')], 'a', 'x')).toBe(false) // walks x↔y once, never reaches a
  })
})

describe('candidatePrerequisites', () => {
  it('excludes the task itself, existing prerequisites and loop-forming tasks', () => {
    const tasks = [t('a'), t('b'), t('c'), t('d')]
    // a is blocked by b; c is blocked by a (so a→c would loop: c depends on a, a depends on c)
    const edges = [e('a', 'b'), e('c', 'a')]
    expect(candidatePrerequisites(tasks, edges, 'a').map((x) => x.id)).toEqual(['d'])
  })
})

describe('dependentsOf', () => {
  it('lists tasks that are waiting on this one', () => {
    expect(dependentsOf([e('a', 'z'), e('b', 'z'), e('c', 'y')], 'z')).toEqual(['a', 'b'])
  })
})
