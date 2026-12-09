import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

/**
 * Bug: a server action that THROWS (network drop between the onLine check and the
 * request, a 500, a missing env) escaped the startTransition in moveTask /
 * rescheduleTask. React routes an error thrown inside a transition to the nearest
 * error boundary, so one failed status change replaced the whole project page with
 * "This page couldn't load". Actions that *return* { error } were already handled
 * with a toast; only the thrown case crashed.
 */

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn() } }))

const updateTaskStatus = vi.fn()
vi.mock('@/app/actions/tasks', () => ({ updateTaskStatus: (...a: unknown[]) => updateTaskStatus(...a) }))

const updateTask = vi.fn()
vi.mock('@/app/actions/task-details', () => ({ updateTask: (...a: unknown[]) => updateTask(...a) }))

// Pass the server-rendered tasks straight through; offline caching is not under test.
vi.mock('@/lib/offline/offline-tasks', () => ({ useOfflineBoardTasks: (_id: string, initial: any[]) => initial }))

// Heavy children that touch server actions / the drawer fetch are irrelevant here.
vi.mock('@/components/tasks/task-detail-drawer', () => ({ TaskDetailDrawer: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/create-task-dialog', () => ({ CreateTaskDialog: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))
vi.mock('@/app/actions/focus', () => ({ startFocusSession: vi.fn() }))

import { BoardClient } from '@/app/dashboard/projects/[projectId]/board-client'

const tasks = [
  { id: 't1', title: 'Write docs', status: 'backlog', priority: 'low', deadline: '2026-12-20T12:00:00.000Z', owner_id: null, owner: null, label_ids: [], workspace_id: 'w' },
]

function renderBoard() {
  return render(
    <BoardClient project={{ id: 'p1', name: 'P' }} initialTasks={tasks} canEdit currentUserId="u1" todayKey="2026-12-10" initialView="list" />
  )
}

describe('BoardClient when a server action throws', () => {
  beforeEach(() => {
    toastError.mockClear()
    updateTaskStatus.mockReset()
    updateTask.mockReset()
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
  })

  it('shows a toast and keeps the page when a status change throws', async () => {
    updateTaskStatus.mockRejectedValue(new Error('network down'))
    renderBoard()

    fireEvent.change(screen.getByLabelText('Status of Write docs'), { target: { value: 'doing' } })

    await waitFor(() => expect(toastError).toHaveBeenCalled())
    expect(screen.getByRole('tab', { name: 'List' })).toBeInTheDocument() // the board survived
    // optimistic move rolled back: the task is still in Backlog
    expect(screen.getByLabelText('Status of Write docs')).toHaveValue('backlog')
  })

  it('still toasts a RETURNED error (existing behaviour)', async () => {
    updateTaskStatus.mockResolvedValue({ success: false, error: { message: 'Not allowed' } })
    renderBoard()
    fireEvent.change(screen.getByLabelText('Status of Write docs'), { target: { value: 'doing' } })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Not allowed'))
  })

  it('does not call the server when a status change is a no-op', async () => {
    renderBoard()
    fireEvent.change(screen.getByLabelText('Status of Write docs'), { target: { value: 'backlog' } })
    await new Promise((r) => setTimeout(r, 20))
    expect(updateTaskStatus).not.toHaveBeenCalled()
  })
})
