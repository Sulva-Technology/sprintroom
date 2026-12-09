import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))

const createSubtask = vi.fn()
const addDependency = vi.fn()
const removeDependency = vi.fn()
vi.mock('@/app/actions/hierarchy', () => ({
  createSubtask: (...a: unknown[]) => createSubtask(...a),
  addDependency: (...a: unknown[]) => addDependency(...a),
  removeDependency: (...a: unknown[]) => removeDependency(...a),
}))
const updateTaskStatus = vi.fn()
const deleteTask = vi.fn()
vi.mock('@/app/actions/tasks', () => ({
  updateTaskStatus: (...a: unknown[]) => updateTaskStatus(...a),
  deleteTask: (...a: unknown[]) => deleteTask(...a),
}))

import { SubtasksSection } from '@/components/tasks/subtasks-section'
import { DependenciesSection } from '@/components/tasks/dependencies-section'

beforeEach(() => {
  for (const f of [toastError, createSubtask, addDependency, removeDependency, updateTaskStatus, deleteTask]) f.mockReset()
  for (const f of [createSubtask, addDependency, removeDependency, updateTaskStatus, deleteTask]) f.mockResolvedValue({ success: true })
})

describe('SubtasksSection', () => {
  const subs = [{ id: 's1', title: 'Draft', status: 'done' }, { id: 's2', title: 'Review', status: 'doing' }]
  const mount = (over: Record<string, unknown> = {}) => {
    const onChanged = vi.fn()
    render(<SubtasksSection taskId="t1" projectId="p1" parent={null} subtasks={subs} onChanged={onChanged} {...over} />)
    return onChanged
  }

  it('shows progress', () => {
    mount()
    expect(screen.getByText('1/2')).toBeInTheDocument()
  })

  it('adds a subtask on submit, clears the box and refreshes', async () => {
    const onChanged = mount()
    fireEvent.change(screen.getByLabelText('New subtask title'), { target: { value: '  Write tests  ' } })
    fireEvent.click(screen.getByRole('button', { name: /add/i }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(createSubtask).toHaveBeenCalledWith('t1', 'Write tests', 'p1')
    expect(screen.getByLabelText('New subtask title')).toHaveValue('')
  })

  it('keeps the typed title and toasts when adding fails', async () => {
    createSubtask.mockResolvedValue({ success: false, error: { message: 'Subtasks cannot have their own subtasks' } })
    const onChanged = mount()
    fireEvent.change(screen.getByLabelText('New subtask title'), { target: { value: 'Oops' } })
    fireEvent.click(screen.getByRole('button', { name: /add/i }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Subtasks cannot have their own subtasks'))
    expect(onChanged).not.toHaveBeenCalled()
    expect(screen.getByLabelText('New subtask title')).toHaveValue('Oops')
  })

  it('does not call the server for a blank title', () => {
    mount()
    fireEvent.change(screen.getByLabelText('New subtask title'), { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: /add/i })).toBeDisabled()
    expect(createSubtask).not.toHaveBeenCalled()
  })

  it('toggles a subtask done / not done', async () => {
    const onChanged = mount()
    fireEvent.click(screen.getByLabelText('Mark "Review" done'))
    await waitFor(() => expect(updateTaskStatus).toHaveBeenCalledWith('s2', 'done', { projectId: 'p1' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    fireEvent.click(screen.getByLabelText('Mark "Draft" not done'))
    await waitFor(() => expect(updateTaskStatus).toHaveBeenCalledWith('s1', 'backlog', { projectId: 'p1' }))
  })

  it('deletes a subtask', async () => {
    const onChanged = mount()
    fireEvent.click(screen.getByLabelText('Delete subtask "Draft"'))
    await waitFor(() => expect(deleteTask).toHaveBeenCalledWith('s1', 'p1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('survives a thrown action: toast, no crash', async () => {
    createSubtask.mockRejectedValue(new Error('network down'))
    mount()
    fireEvent.change(screen.getByLabelText('New subtask title'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: /add/i }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not add the subtask'))
  })

  it('for a subtask, shows its parent and offers no way to nest further', () => {
    mount({ parent: { id: 'p', title: 'Big feature' }, subtasks: [] })
    expect(screen.getByText('Big feature')).toBeInTheDocument()
    expect(screen.queryByLabelText('New subtask title')).toBeNull()
  })
})

describe('DependenciesSection', () => {
  const blockedBy = [{ edgeId: 'e1', task: { id: 'a', title: 'Design', status: 'doing' } }, { edgeId: 'e2', task: { id: 'b', title: 'Spec', status: 'done' } }]
  const mount = (over: Record<string, unknown> = {}) => {
    const onChanged = vi.fn()
    render(
      <DependenciesSection taskId="t1" projectId="p1" blockedBy={blockedBy} blocking={[{ edgeId: 'e3', task: { id: 'c', title: 'Launch', status: 'backlog' } }]} candidates={[{ id: 'x', title: 'Candidate X', status: 'backlog' }]} onChanged={onChanged} {...over} />
    )
    return onChanged
  }

  it('summarises how many prerequisites are still open', () => {
    mount()
    expect(screen.getByText('Waiting on 1')).toBeInTheDocument() // Design open, Spec done
  })

  it('shows no waiting chip once every prerequisite is done', () => {
    mount({ blockedBy: [blockedBy[1]] })
    expect(screen.queryByText(/Waiting on/)).toBeNull()
  })

  it('lists what this task is blocking', () => {
    mount()
    expect(screen.getByText('Launch')).toBeInTheDocument()
  })

  it('adds the chosen prerequisite', async () => {
    const onChanged = mount()
    fireEvent.change(screen.getByLabelText('Add a prerequisite'), { target: { value: 'x' } })
    await waitFor(() => expect(addDependency).toHaveBeenCalledWith('t1', 'x', 'p1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('surfaces the database’s loop error as a toast and does not refresh', async () => {
    addDependency.mockResolvedValue({ success: false, error: { message: 'This dependency would create a loop' } })
    const onChanged = mount()
    fireEvent.change(screen.getByLabelText('Add a prerequisite'), { target: { value: 'x' } })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('This dependency would create a loop'))
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('removes a prerequisite by its edge id', async () => {
    const onChanged = mount()
    fireEvent.click(screen.getByLabelText('Remove prerequisite "Design"'))
    await waitFor(() => expect(removeDependency).toHaveBeenCalledWith('e1', 'p1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('disables the picker when nothing can be added', () => {
    mount({ candidates: [] })
    expect(screen.getByLabelText('Add a prerequisite')).toBeDisabled()
  })
})
