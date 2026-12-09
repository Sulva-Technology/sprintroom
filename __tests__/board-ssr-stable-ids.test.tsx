import { describe, expect, it, vi } from 'vitest'
import { renderToString } from 'react-dom/server'

/**
 * Bug: dnd-kit numbers its aria-describedby ids from a module-level counter
 * ("DndDescribedBy-0", "-1", …). The server render and the client hydration each
 * advance that counter independently, so the ids disagree and React logs
 * "A tree hydrated but some attributes of the server rendered HTML didn't match".
 * Giving every DndContext an explicit id makes the output deterministic.
 */
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/app/actions/tasks', () => ({ updateTaskStatus: vi.fn() }))
vi.mock('@/app/actions/task-details', () => ({ updateTask: vi.fn() }))
vi.mock('@/app/actions/focus', () => ({ startFocusSession: vi.fn() }))
vi.mock('@/lib/offline/offline-tasks', () => ({ useOfflineBoardTasks: (_id: string, initial: any[]) => initial }))
vi.mock('@/components/tasks/task-detail-drawer', () => ({ TaskDetailDrawer: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/create-task-dialog', () => ({ CreateTaskDialog: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { BoardClient } from '@/app/dashboard/projects/[projectId]/board-client'

const tasks = [
  { id: 't1', title: 'A', status: 'backlog', priority: 'low', deadline: '2026-12-20T12:00:00.000Z', owner_id: null, owner: null, label_ids: [], workspace_id: 'w' },
  { id: 't2', title: 'B', status: 'doing', priority: 'low', deadline: '2026-12-12T12:00:00.000Z', owner_id: null, owner: null, label_ids: [], workspace_id: 'w' },
]

const describedBy = (html: string) => Array.from(html.matchAll(/aria-describedby="([^"]+)"/g)).map((m) => m[1])

function html(view: 'board' | 'calendar') {
  return renderToString(<BoardClient project={{ id: 'p1', name: 'P' }} initialTasks={tasks} canEdit currentUserId="u1" todayKey="2026-12-10" initialView={view} />)
}

describe.each(['board', 'calendar'] as const)('%s view server render', (view) => {
  it('produces the same dnd aria ids on every render (so hydration matches)', () => {
    const first = describedBy(html(view))
    const second = describedBy(html(view))
    expect(first.length).toBeGreaterThan(0)
    expect(second).toEqual(first)
  })
})
