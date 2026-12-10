import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'

const toastError = vi.fn()
const toastSuccess = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) } }))
const createSavedView = vi.fn()
const updateSavedView = vi.fn()
const deleteSavedView = vi.fn()
vi.mock('@/app/actions/saved-views', () => ({
  createSavedView: (...a: unknown[]) => createSavedView(...a),
  updateSavedView: (...a: unknown[]) => updateSavedView(...a),
  deleteSavedView: (...a: unknown[]) => deleteSavedView(...a),
}))

import { SavedViewsMenu } from '@/app/dashboard/projects/[projectId]/saved-views-menu'
import { DEFAULT_VIEW_CONFIG, type ViewConfig } from '@/lib/tasks/saved-views'
import type { SavedViewRow } from '@/app/actions/saved-views'

const mine: SavedViewRow = { id: 'v1', name: 'Overdue', shared: false, created_by: 'me', config: { view: 'list', filters: { due: 'overdue' } } }
const team: SavedViewRow = { id: 'v2', name: 'Sprint', shared: true, created_by: 'bob', config: {} }

/** Hosts the menu the way the board does: it owns the current config and the active id. */
function Host({ views, canEdit = true, initial = DEFAULT_VIEW_CONFIG, onApply = vi.fn() }: { views: SavedViewRow[]; canEdit?: boolean; initial?: ViewConfig; onApply?: (v: SavedViewRow) => void }) {
  const [current, setCurrent] = useState<ViewConfig>(initial)
  const [activeId, setActiveId] = useState<string | null>(null)
  return (
    <>
      <button onClick={() => setCurrent({ ...current, view: 'calendar' })}>change-layout</button>
      <SavedViewsMenu projectId="p1" views={views} currentUserId="me" canEdit={canEdit} current={current} activeId={activeId} onActiveChange={setActiveId} onApply={onApply} />
    </>
  )
}

const select = () => screen.getByLabelText('Saved views', { selector: 'select' }) as HTMLSelectElement

beforeEach(() => {
  for (const f of [toastError, toastSuccess, createSavedView, updateSavedView, deleteSavedView]) f.mockReset()
  createSavedView.mockResolvedValue({ success: true, view: { id: 'new', name: 'Mine', shared: false, created_by: 'me', config: {} } })
  updateSavedView.mockResolvedValue({ success: true, view: mine })
  deleteSavedView.mockResolvedValue({ success: true })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('SavedViewsMenu', () => {
  it('lists mine first, then the team\'s, and labels sharing', () => {
    render(<Host views={[team, mine]} />)
    const labels = Array.from(select().options).map((o) => o.textContent)
    expect(labels).toEqual(['Saved views…', 'Overdue', 'Sprint · team'])
  })

  it('says so when there are none', () => {
    render(<Host views={[]} />)
    expect(select().options[0]).toHaveTextContent('No saved views')
  })

  it('choosing a view applies it', () => {
    const onApply = vi.fn()
    render(<Host views={[mine]} onApply={onApply} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    expect(onApply).toHaveBeenCalledWith(mine)
    expect(select().value).toBe('v1')
  })

  it('shows "Unsaved changes" + Update only after the live state drifts from the saved view, and Update saves it', async () => {
    // Start already matching the stored config so the badge is initially absent.
    const matching: ViewConfig = { view: 'list', showSubtasks: false, filters: { ...DEFAULT_VIEW_CONFIG.filters, due: 'overdue' } }
    render(<Host views={[mine]} initial={matching} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update view' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('change-layout'))
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Update view' }))
    await waitFor(() => expect(updateSavedView).toHaveBeenCalledWith('p1', 'v1', { config: expect.objectContaining({ view: 'calendar' }) }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled())
  })

  it('a teammate\'s shared view can be applied but not updated, shared, or deleted from here', () => {
    const matching: ViewConfig = DEFAULT_VIEW_CONFIG
    render(<Host views={[team]} initial={matching} />)
    fireEvent.change(select(), { target: { value: 'v2' } })
    fireEvent.click(screen.getByText('change-layout'))
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update view' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Delete view/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Share/ })).not.toBeInTheDocument()
  })

  it('saves the current view under a name, selects it, and closes the form', async () => {
    render(<Host views={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: '  Mine  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(createSavedView).toHaveBeenCalledWith('p1', 'Mine', DEFAULT_VIEW_CONFIG, false))
    await waitFor(() => expect(select().value).toBe('new'))
    expect(screen.queryByLabelText('View name')).not.toBeInTheDocument()
  })

  it('a viewer (cannot edit) is never offered team sharing and never sends shared=true', async () => {
    render(<Host views={[]} canEdit={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
    expect(screen.queryByLabelText('Share with team')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'Lens' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(createSavedView).toHaveBeenCalledWith('p1', 'Lens', DEFAULT_VIEW_CONFIG, false))
  })

  it('refuses a blank or clashing name locally, without calling the server', () => {
    render(<Host views={[mine]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(toastError).toHaveBeenLastCalledWith('Give the view a name')
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'overdue' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(toastError).toHaveBeenLastCalledWith('You already have a view with that name')
    expect(createSavedView).not.toHaveBeenCalled()
  })

  it('REGRESSION: a failed save keeps the form open (nothing is lost) and adds no phantom view', async () => {
    createSavedView.mockResolvedValue({ success: false, error: { message: 'You do not have permission to do that' } })
    render(<Host views={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'Team lens' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You do not have permission to do that'))
    expect(screen.getByLabelText('View name')).toHaveValue('Team lens')
    expect(select().options).toHaveLength(1)
  })

  it('REGRESSION: a server action that THROWS becomes a toast, not a crashed page', async () => {
    createSavedView.mockRejectedValue(new Error('network'))
    render(<Host views={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save view' }))
    fireEvent.change(screen.getByLabelText('View name'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save the view'))
    expect(screen.getByLabelText('View name')).toBeInTheDocument()
  })

  it('deletes after confirmation and drops it from the list at once', async () => {
    render(<Host views={[mine, team]} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete view Overdue' }))
    await waitFor(() => expect(deleteSavedView).toHaveBeenCalledWith('p1', 'v1'))
    await waitFor(() => expect(Array.from(select().options).map((o) => o.value)).toEqual(['', 'v2']))
    expect(select().value).toBe('')
  })

  it('does nothing when the confirmation is declined', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<Host views={[mine]} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete view Overdue' }))
    expect(deleteSavedView).not.toHaveBeenCalled()
  })

  it('REGRESSION: a delete the server refused leaves the view in the list', async () => {
    deleteSavedView.mockResolvedValue({ success: false, error: { message: 'Only the person who made this view or an admin can delete it' } })
    render(<Host views={[mine]} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete view Overdue' }))
    await waitFor(() => expect(toastError).toHaveBeenCalled())
    expect(Array.from(select().options).map((o) => o.value)).toEqual(['', 'v1'])
    expect(select().value).toBe('v1')
  })

  it('toggles sharing and reflects it', async () => {
    updateSavedView.mockResolvedValue({ success: true, view: { ...mine, shared: true } })
    render(<Host views={[mine]} />)
    fireEvent.change(select(), { target: { value: 'v1' } })
    fireEvent.click(screen.getByRole('button', { name: /Share/ }))
    await waitFor(() => expect(updateSavedView).toHaveBeenCalledWith('p1', 'v1', { shared: true }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Shared/ })).toHaveAttribute('aria-pressed', 'true'))
  })
})
