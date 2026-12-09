import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const toastWarning = vi.fn()
vi.mock('sonner', () => ({ toast: { error: vi.fn(), warning: (...a: unknown[]) => toastWarning(...a), success: vi.fn() } }))
const updateTaskStatus = vi.fn()
vi.mock('@/app/actions/tasks', () => ({ updateTaskStatus: (...a: unknown[]) => updateTaskStatus(...a) }))
vi.mock('@/app/actions/task-details', () => ({ updateTask: vi.fn() }))
vi.mock('@/app/actions/focus', () => ({ startFocusSession: vi.fn() }))
vi.mock('@/lib/offline/offline-tasks', () => ({ useOfflineBoardTasks: (_id: string, initial: any[]) => initial }))
vi.mock('@/components/tasks/task-detail-drawer', () => ({ TaskDetailDrawer: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/create-task-dialog', () => ({ CreateTaskDialog: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { BoardClient } from '@/app/dashboard/projects/[projectId]/board-client'

const base = { priority: 'medium', deadline: null, owner_id: null, owner: null, label_ids: [], workspace_id: 'w' }
const tasks = [
  { ...base, id: 'P', title: 'Parent task', status: 'backlog' },
  { ...base, id: 'S1', title: 'Sub one', status: 'done', parent_id: 'P' },
  { ...base, id: 'S2', title: 'Sub two', status: 'doing', parent_id: 'P' },
  { ...base, id: 'Q', title: 'Waiting task', status: 'backlog' },
  { ...base, id: 'R', title: 'Free task', status: 'backlog' },
]
const dependencies = [{ task_id: 'Q', depends_on_id: 'P' }, { task_id: 'R', depends_on_id: 'far-away' }]

function renderList(over: Record<string, unknown> = {}) {
  return render(
    <BoardClient project={{ id: 'p1', name: 'P' }} initialTasks={tasks} canEdit currentUserId="u1" todayKey="2026-12-10" initialView="list" dependencies={dependencies} externalStatus={{ 'far-away': 'done' }} {...over} />
  )
}

describe('BoardClient subtasks and dependencies', () => {
  beforeEach(() => {
    toastWarning.mockClear()
    updateTaskStatus.mockReset()
    updateTaskStatus.mockResolvedValue({ success: true })
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
  })

  it('hides subtasks by default and shows progress on the parent', () => {
    renderList()
    expect(screen.getByText('Parent task')).toBeInTheDocument()
    expect(screen.queryByText('Sub one')).toBeNull()
    expect(screen.getByTitle('1 of 2 subtasks done')).toHaveTextContent('1/2')
  })

  it('reveals subtasks with the toggle, and counts them', () => {
    renderList()
    fireEvent.click(screen.getByLabelText(/Show subtasks \(2\)/))
    expect(screen.getByText('Sub one')).toBeInTheDocument()
    expect(screen.getByText('Sub two')).toBeInTheDocument()
  })

  it('offers no toggle when the project has no subtasks', () => {
    renderList({ initialTasks: tasks.filter((t) => !('parent_id' in t)) })
    expect(screen.queryByLabelText(/Show subtasks/)).toBeNull()
  })

  it('marks a task that is waiting on an unfinished prerequisite', () => {
    renderList()
    expect(screen.getByTitle('Waiting on 1 unfinished prerequisite')).toHaveTextContent('Waiting on 1')
  })

  it('does not mark a task whose prerequisite (in another project) is done', () => {
    renderList()
    const free = screen.getByText('Free task').closest('li')!
    expect(within(free).queryByText(/Waiting on/)).toBeNull()
  })

  it('warns, but still moves, a task that is waiting on a prerequisite', async () => {
    renderList()
    fireEvent.change(screen.getByLabelText('Status of Waiting task'), { target: { value: 'doing' } })
    await waitFor(() => expect(updateTaskStatus).toHaveBeenCalledWith('Q', 'doing', { projectId: 'p1' }))
    expect(toastWarning).toHaveBeenCalledWith(expect.stringMatching(/waiting on 1 prerequisite/i))
  })

  it('does not warn when moving a task that has nothing to wait on', async () => {
    renderList()
    fireEvent.change(screen.getByLabelText('Status of Free task'), { target: { value: 'doing' } })
    await waitFor(() => expect(updateTaskStatus).toHaveBeenCalled())
    expect(toastWarning).not.toHaveBeenCalled()
  })

  it('does not warn when moving a waiting task back to backlog', async () => {
    renderList({ initialTasks: tasks.map((t) => (t.id === 'Q' ? { ...t, status: 'doing' } : t)) })
    fireEvent.change(screen.getByLabelText('Status of Waiting task'), { target: { value: 'backlog' } })
    await waitFor(() => expect(updateTaskStatus).toHaveBeenCalled())
    expect(toastWarning).not.toHaveBeenCalled()
  })
})
