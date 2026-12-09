import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }))
const deleteTask = vi.fn()
const updateTaskStatus = vi.fn()
vi.mock('@/app/actions/tasks', () => ({ deleteTask: (...a: unknown[]) => deleteTask(...a), updateTaskStatus: (...a: unknown[]) => updateTaskStatus(...a) }))
vi.mock('@/app/dashboard/projects/[projectId]/mark-blocked-dialog', () => ({ MarkBlockedDialog: () => null }))

import { StatusMenu } from '@/app/dashboard/projects/[projectId]/status-menu'

const task = { id: 't1', status: 'backlog', workspace_id: 'w' }

beforeEach(() => {
  toastError.mockReset(); deleteTask.mockReset(); updateTaskStatus.mockReset()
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
})
