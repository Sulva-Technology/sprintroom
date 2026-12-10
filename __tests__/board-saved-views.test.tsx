import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const toastWarning = vi.fn()
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: (...a: unknown[]) => toastWarning(...a) } }))
vi.mock('@/app/actions/tasks', () => ({ updateTaskStatus: vi.fn() }))
vi.mock('@/app/actions/task-details', () => ({ updateTask: vi.fn() }))
vi.mock('@/app/actions/focus', () => ({ startFocusSession: vi.fn() }))
vi.mock('@/app/actions/bulk', () => ({ bulkUpdateTasks: vi.fn(), bulkAssignOwner: vi.fn(), bulkDeleteTasks: vi.fn() }))
vi.mock('@/app/actions/saved-views', () => ({ createSavedView: vi.fn(), updateSavedView: vi.fn(), deleteSavedView: vi.fn() }))
vi.mock('@/lib/offline/offline-tasks', () => ({ useOfflineBoardTasks: (_id: string, initial: any[]) => initial }))
vi.mock('@/components/tasks/task-detail-drawer', () => ({ TaskDetailDrawer: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/create-task-dialog', () => ({ CreateTaskDialog: () => null }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { BoardClient } from '@/app/dashboard/projects/[projectId]/board-client'

const base = { deadline: null, owner_id: null, owner: null, label_ids: [] as string[], workspace_id: 'w', status: 'backlog' }
const tasks = [
  { ...base, id: 'a', title: 'Alpha', priority: 'low' },
  { ...base, id: 'b', title: 'Bravo', priority: 'urgent' },
  { ...base, id: 'c', title: 'Charlie', priority: 'urgent', label_ids: ['l1'] },
]
const labels = [{ id: 'l1', name: 'Bug', color: 'red' }]

const urgentList = { id: 'v1', name: 'Urgent list', shared: false, created_by: 'me', config: { view: 'list', filters: { priority: 'urgent' } } }
const staleLabel = { id: 'v2', name: 'Old bugs', shared: false, created_by: 'me', config: { view: 'table', filters: { label: 'deleted-label' } } }
const garbage = { id: 'v3', name: 'Corrupt', shared: true, created_by: 'bob', config: { view: 'hologram', filters: 'oops' } }

function mount(savedViews: any[]) {
  return render(
    <BoardClient project={{ id: 'p1', name: 'P' }} initialTasks={tasks} canEdit currentUserId="me" todayKey="2026-12-10" labels={labels} savedViews={savedViews} />,
  )
}
const pickView = (id: string) => fireEvent.change(screen.getByLabelText('Saved views', { selector: 'select' }), { target: { value: id } })

beforeEach(() => {
  toastWarning.mockReset()
  window.history.replaceState(null, '', '/dashboard/projects/p1')
})

describe('applying a saved view to the board', () => {
  it('switches the layout AND the filters, and keeps the URL shareable', () => {
    mount([urgentList])
    expect(screen.getByRole('tab', { name: 'Board', selected: true })).toBeInTheDocument()
    pickView('v1')
    expect(screen.getByRole('tab', { name: 'List', selected: true })).toBeInTheDocument()
    expect(screen.getByLabelText('Filter by priority')).toHaveValue('urgent')
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument() // low priority is filtered out
    expect(screen.getByText('Bravo')).toBeInTheDocument()
    expect(window.location.search).toBe('?view=list')
  })

  it('REGRESSION: a view naming a deleted label shows the tasks (filter reset) and says why, instead of an empty board', () => {
    mount([staleLabel])
    pickView('v2')
    expect(screen.getByRole('tab', { name: 'Table', selected: true })).toBeInTheDocument()
    expect(screen.getByLabelText('Filter by label')).toHaveValue('all')
    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(toastWarning).toHaveBeenCalledWith(expect.stringMatching(/label in this view no longer exists/))
  })

  it('a corrupt stored config degrades to defaults instead of breaking the page', () => {
    mount([garbage])
    pickView('v3')
    expect(screen.getByRole('tab', { name: 'Board', selected: true })).toBeInTheDocument()
    expect(screen.getByLabelText('Filter by priority')).toHaveValue('all')
    expect(toastWarning).not.toHaveBeenCalled()
  })

  it('manually changing a filter afterwards marks the view as modified', () => {
    mount([urgentList])
    pickView('v1')
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'low' } })
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'urgent' } })
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
  })
})
