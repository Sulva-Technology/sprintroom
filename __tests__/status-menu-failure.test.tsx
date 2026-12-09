import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
const toastSuccess = vi.fn()
const toastWarning = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a), warning: (...a: unknown[]) => toastWarning(...a) } }))
const duplicateTask = vi.fn()
vi.mock('@/app/actions/duplicate-task', () => ({ duplicateTask: (...a: unknown[]) => duplicateTask(...a) }))
const deleteTask = vi.fn()
const updateTaskStatus = vi.fn()
vi.mock('@/app/actions/tasks', () => ({ deleteTask: (...a: unknown[]) => deleteTask(...a), updateTaskStatus: (...a: unknown[]) => updateTaskStatus(...a) }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { StatusMenu } from '@/app/dashboard/projects/[projectId]/status-menu'

const task = { id: 't1', status: 'backlog', workspace_id: 'w' }

beforeEach(() => {
  toastError.mockReset(); toastSuccess.mockReset(); toastWarning.mockReset(); duplicateTask.mockReset(); deleteTask.mockReset(); updateTaskStatus.mockReset()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
})

// Base UI opens its menu on pointer events, so send the full sequence a real click produces.
function press(el: Element) {
  fireEvent.pointerDown(el); fireEvent.mouseDown(el); fireEvent.pointerUp(el); fireEvent.mouseUp(el); fireEvent.click(el)
}
async function open() {
  press(screen.getByRole('button'))
  return { click: async (el: Element) => press(el) }
}

describe('StatusMenu failures are shown, never swallowed or fatal', () => {
  it('a refused delete (RLS: zero rows) shows the server message', async () => {
    deleteTask.mockResolvedValue({ success: false, error: { message: 'Task not found, or you do not have permission to delete it' } })
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Delete Task'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Task not found, or you do not have permission to delete it'))
  })

  it('a thrown delete is caught (it used to escape into the error boundary)', async () => {
    deleteTask.mockRejectedValue(new Error('network down'))
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Delete Task'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not delete the task'))
  })

  it('a refused standalone move shows the message', async () => {
    updateTaskStatus.mockResolvedValue({ success: false, error: { message: 'Task not found, or you do not have permission to change it' } })
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Move to done'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Task not found, or you do not have permission to change it'))
  })

  it('declining the confirmation deletes nothing', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Delete Task'))
    expect(deleteTask).not.toHaveBeenCalled()
  })

  it('Duplicate calls the action and confirms', async () => {
    duplicateTask.mockResolvedValue({ success: true, id: 'n' })
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Duplicate'))
    await waitFor(() => expect(duplicateTask).toHaveBeenCalledWith('t1', 'p1'))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Task duplicated'))
  })

  it('a partial duplicate is surfaced as a warning, not a clean success', async () => {
    duplicateTask.mockResolvedValue({ success: true, id: 'n', warning: 'Duplicated, but the labels could not be copied' })
    render(<StatusMenu task={task} projectId="p1" />)
    const user = await open()
    await user.click(await screen.findByText('Duplicate'))
    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith('Duplicated, but the labels could not be copied'))
    expect(toastSuccess).not.toHaveBeenCalled()
  })

  it('a failed or thrown duplicate toasts and does not crash', async () => {
    duplicateTask.mockResolvedValueOnce({ success: false, error: { message: 'You do not have permission to create tasks here' } })
    render(<StatusMenu task={task} projectId="p1" />)
    let user = await open()
    await user.click(await screen.findByText('Duplicate'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You do not have permission to create tasks here'))
    duplicateTask.mockRejectedValueOnce(new Error('network down'))
    user = await open()
    await user.click(await screen.findByText('Duplicate'))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not duplicate the task'))
  })
})
