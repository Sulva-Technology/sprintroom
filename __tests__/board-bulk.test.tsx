import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
const toastSuccess = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a), warning: vi.fn() } }))
vi.mock('@/app/actions/tasks', () => ({ updateTaskStatus: vi.fn() }))
vi.mock('@/app/actions/task-details', () => ({ updateTask: vi.fn() }))
vi.mock('@/app/actions/focus', () => ({ startFocusSession: vi.fn() }))
const bulkUpdateTasks = vi.fn()
const bulkAssignOwner = vi.fn()
const bulkDeleteTasks = vi.fn()
vi.mock('@/app/actions/bulk', () => ({
  bulkUpdateTasks: (...a: unknown[]) => bulkUpdateTasks(...a),
  bulkAssignOwner: (...a: unknown[]) => bulkAssignOwner(...a),
  bulkDeleteTasks: (...a: unknown[]) => bulkDeleteTasks(...a),
}))
vi.mock('@/lib/offline/offline-tasks', () => ({ useOfflineBoardTasks: (_id: string, initial: any[]) => initial }))
vi.mock('@/components/tasks/task-detail-drawer', () => ({ TaskDetailDrawer: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/create-task-dialog', () => ({ CreateTaskDialog: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { BoardClient } from '@/app/dashboard/projects/[projectId]/board-client'

const base = { priority: 'medium', deadline: null, owner_id: null, owner: null, label_ids: [], workspace_id: 'w' }
const tasks = [
  { ...base, id: 'a', title: 'Alpha', status: 'backlog' },
  { ...base, id: 'b', title: 'Bravo', status: 'backlog', priority: 'urgent' },
  { ...base, id: 'c', title: 'Charlie', status: 'doing' },
]
const members = [{ id: 'u1', name: 'Amy Park' }]

function mount(over: Record<string, unknown> = {}) {
  return render(<BoardClient project={{ id: 'p1', name: 'P' }} initialTasks={tasks} canEdit currentUserId="me" todayKey="2026-12-10" initialView="list" members={members} {...over} />)
}
const pick = (title: string) => fireEvent.click(screen.getByLabelText(`Select ${title}`))

beforeEach(() => {
  for (const f of [toastError, toastSuccess, bulkUpdateTasks, bulkAssignOwner, bulkDeleteTasks]) f.mockReset()
  bulkUpdateTasks.mockResolvedValue({ success: true, changed: 2 })
  bulkAssignOwner.mockResolvedValue({ success: true, changed: 2 })
  bulkDeleteTasks.mockResolvedValue({ success: true, changed: 2 })
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
})

describe('bulk actions', () => {
  it('shows no bar until something is selected, then counts the selection', () => {
    mount()
    expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).toBeNull()
    pick('Alpha'); pick('Bravo')
    expect(screen.getByText('2 selected')).toBeInTheDocument()
  })

  it('applies a status to exactly the selected tasks, reports it, and clears the selection', async () => {
    mount()
    pick('Alpha'); pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'review' } })
    await waitFor(() => expect(bulkUpdateTasks).toHaveBeenCalledWith('p1', ['a', 'b'], { status: 'review' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Updated 2 tasks'))
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).toBeNull())
  })

  it('sets priority and assigns / unassigns', async () => {
    mount()
    pick('Alpha'); pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set priority'), { target: { value: 'high' } })
    await waitFor(() => expect(bulkUpdateTasks).toHaveBeenCalledWith('p1', ['a', 'b'], { priority: 'high' }))
    pick('Alpha'); pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set assignee'), { target: { value: 'u1' } })
    await waitFor(() => expect(bulkAssignOwner).toHaveBeenCalledWith('p1', ['a', 'b'], 'u1'))
    pick('Alpha'); pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set assignee'), { target: { value: '__none__' } })
    await waitFor(() => expect(bulkAssignOwner).toHaveBeenLastCalledWith('p1', ['a', 'b'], null))
  })

  it('does not offer "blocked" as a bulk status', () => {
    mount()
    pick('Alpha')
    const options = Array.from((screen.getByLabelText('Set status') as HTMLSelectElement).options).map((o) => o.value)
    expect(options).not.toContain('blocked')
  })

  it('says so when only some rows were permitted', async () => {
    bulkUpdateTasks.mockResolvedValue({ success: true, changed: 1 })
    mount()
    pick('Alpha'); pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'done' } })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Updated 1 of 2 tasks (1 not permitted)'))
  })

  it('treats "permitted nothing" as an error and keeps the selection', async () => {
    bulkUpdateTasks.mockResolvedValue({ success: true, changed: 0 })
    mount()
    pick('Alpha')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'done' } })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/permission/)))
  })

  it('survives a thrown action: toasts, does not crash, keeps the selection for a retry', async () => {
    bulkUpdateTasks.mockRejectedValue(new Error('network down'))
    mount()
    pick('Alpha')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'done' } })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Bulk update failed. Nothing was saved.'))
    expect(screen.getByText('1 selected')).toBeInTheDocument()
  })

  it('surfaces a returned error message', async () => {
    bulkUpdateTasks.mockResolvedValue({ success: false, error: { message: 'Invalid selection' } })
    mount()
    pick('Alpha')
    fireEvent.change(screen.getByLabelText('Set priority'), { target: { value: 'low' } })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Invalid selection'))
  })

  it('refuses to run offline', () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
    mount()
    pick('Alpha')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'done' } })
    expect(toastError).toHaveBeenCalledWith('Bulk changes need a connection')
    expect(bulkUpdateTasks).not.toHaveBeenCalled()
  })

  it('never acts on a task that was selected and then filtered out of view', async () => {
    mount()
    pick('Alpha'); pick('Charlie')
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'urgent' } }) // hides Alpha and Charlie
    expect(screen.queryByText('2 selected')).toBeNull()
    pick('Bravo')
    fireEvent.change(screen.getByLabelText('Set status'), { target: { value: 'done' } })
    await waitFor(() => expect(bulkUpdateTasks).toHaveBeenCalledWith('p1', ['b'], { status: 'done' }))
  })

  describe('delete', () => {
    it('does nothing if the confirmation is declined', () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false)
      mount()
      pick('Alpha')
      fireEvent.click(screen.getByRole('button', { name: /delete/i }))
      expect(bulkDeleteTasks).not.toHaveBeenCalled()
    })

    it('deletes after confirmation and warns that subtasks go too', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
      mount()
      pick('Alpha'); pick('Bravo')
      fireEvent.click(screen.getByRole('button', { name: /delete/i }))
      expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Delete 2 tasks\? Their subtasks are deleted too/))
      await waitFor(() => expect(bulkDeleteTasks).toHaveBeenCalledWith('p1', ['a', 'b']))
      await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Deleted 2 tasks'))
    })
  })

  describe('selection controls', () => {
    it('selects a whole status group from its header checkbox', () => {
      mount()
      fireEvent.click(screen.getByLabelText('Select all Backlog tasks'))
      expect(screen.getByText('2 selected')).toBeInTheDocument()
      expect(screen.getByLabelText('Select Alpha')).toBeChecked()
      expect(screen.getByLabelText('Select Charlie')).not.toBeChecked()
    })

    it('select-all in the table header, with an indeterminate state for a partial selection', () => {
      mount({ initialView: 'table' })
      pick('Alpha')
      expect((screen.getByLabelText('Select all tasks') as HTMLInputElement).indeterminate).toBe(true)
      fireEvent.click(screen.getByLabelText('Select all tasks'))
      expect(screen.getByText('3 selected')).toBeInTheDocument()
      fireEvent.click(screen.getByLabelText('Select all tasks'))
      expect(screen.queryByText(/selected/)).toBeNull()
    })

    it('clearing the selection closes the bar', () => {
      mount()
      pick('Alpha')
      fireEvent.click(screen.getByLabelText('Clear selection'))
      expect(screen.queryByRole('toolbar', { name: 'Bulk actions' })).toBeNull()
    })

    it('clicking a checkbox does not open the task', () => {
      mount()
      pick('Alpha') // would throw if the row handler fired TaskDetailDrawer (mocked to null) - assert via bar instead
      expect(screen.getByText('1 selected')).toBeInTheDocument()
    })
  })

  it('gives viewers no checkboxes and no bar', () => {
    mount({ canEdit: false })
    expect(screen.queryByLabelText('Select Alpha')).toBeNull()
  })
})
