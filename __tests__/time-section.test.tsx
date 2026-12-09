import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const toastError = vi.fn()
const toastSuccess = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) } }))
const logTime = vi.fn()
const deleteTimeEntry = vi.fn()
vi.mock('@/app/actions/time-entries', () => ({
  logTime: (...a: unknown[]) => logTime(...a),
  deleteTimeEntry: (...a: unknown[]) => deleteTimeEntry(...a),
}))

import { TimeSection, type TimeEntryRow } from '@/components/tasks/time-section'

const entry = (over: Partial<TimeEntryRow> = {}): TimeEntryRow => ({
  id: 'e1', user_id: 'me', minutes: 90, entry_date: '2026-12-08', note: 'spec review', created_at: '2026-12-08T10:00:00Z',
  author: { full_name: 'Me Myself' }, ...over,
})

function mount(over: Record<string, unknown> = {}) {
  const onChanged = vi.fn()
  render(
    <TimeSection taskId="t1" projectId="p1" entries={[]} focusSessions={[]} estimatePomodoros={0}
      currentUserId="me" myRole="member" todayKey="2026-12-09" onChanged={onChanged} {...over} />,
  )
  return { onChanged }
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  for (const f of [toastError, toastSuccess, logTime, deleteTimeEntry]) f.mockReset()
  logTime.mockResolvedValue({ success: true })
  deleteTimeEntry.mockResolvedValue({ success: true })
})

describe('TimeSection', () => {
  it('shows total = manual + completed focus sessions, with the split spelled out', () => {
    mount({
      entries: [entry({ minutes: 30 })],
      focusSessions: [{ status: 'completed', duration_minutes: 25 }, { status: 'abandoned', duration_minutes: 25 }],
    })
    expect(screen.getByTestId('time-total')).toHaveTextContent('55m')
    expect(screen.getByText(/25m from completed focus sessions · 30m logged manually/)).toBeInTheDocument()
  })

  it('shows time left against the estimate, and flags an overrun', () => {
    mount({ entries: [entry({ minutes: 30 })], estimatePomodoros: 4 }) // estimate 100m
    expect(screen.getByTestId('time-estimate')).toHaveTextContent('1h 10m left of the 1h 40m estimate')
  })

  it('flags an overrun', () => {
    mount({ entries: [entry({ minutes: 150 })], estimatePomodoros: 4 })
    expect(screen.getByTestId('time-estimate')).toHaveTextContent('50m over the 1h 40m estimate')
  })

  it('shows no estimate line when there is no estimate', () => {
    mount({ entries: [entry()] })
    expect(screen.queryByTestId('time-estimate')).toBeNull()
  })

  it('logs "1h30m" as 90 minutes on the chosen date with the note, then clears the form and refreshes', async () => {
    const { onChanged } = mount()
    type('Time spent', '1h30m'); type('Date', '2026-12-07'); type('Note', 'pairing')
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    await waitFor(() => expect(logTime).toHaveBeenCalledWith('t1', 'p1', 90, { entryDate: '2026-12-07', note: 'pairing' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Logged 1h 30m'))
    expect(onChanged).toHaveBeenCalled()
    expect(screen.getByLabelText('Time spent')).toHaveValue('')
    expect(screen.getByLabelText('Note')).toHaveValue('')
  })

  it('defaults the date to the injected local day', () => {
    mount()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-09')
  })

  it.each(['abc', '0', '25h', '-5'])('rejects %j inline and never calls the server', (bad) => {
    mount()
    type('Time spent', bad)
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Enter a duration like/)
    expect(logTime).not.toHaveBeenCalled()
  })

  it('clears the inline error as soon as the person edits the field', () => {
    mount()
    type('Time spent', 'abc')
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    type('Time spent', '4')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('surfaces a returned failure and keeps what was typed so nothing is lost', async () => {
    logTime.mockResolvedValue({ success: false, error: { message: 'You do not have permission to log time on this task' } })
    mount()
    type('Time spent', '30m')
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You do not have permission to log time on this task'))
    expect(screen.getByLabelText('Time spent')).toHaveValue('30m')
  })

  it('survives a thrown action', async () => {
    logTime.mockRejectedValue(new Error('network down'))
    mount()
    type('Time spent', '30m')
    fireEvent.click(screen.getByRole('button', { name: 'Log time' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not log time'))
  })

  it('submits on Enter', async () => {
    mount()
    type('Time spent', '15')
    fireEvent.submit(screen.getByLabelText('Time spent').closest('form')!)
    await waitFor(() => expect(logTime).toHaveBeenCalledWith('t1', 'p1', 15, { entryDate: '2026-12-09', note: undefined }))
  })

  describe('permissions (UX only; RLS is the real gate)', () => {
    it('a viewer sees the entries but no logging form and no delete buttons', () => {
      mount({ myRole: 'viewer', entries: [entry({ user_id: 'me' })] })
      expect(screen.getByText('spec review')).toBeInTheDocument()
      expect(screen.queryByLabelText('Time spent')).toBeNull()
      expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull() // RLS needs author AND editor
    })

    it('a member can remove their own entry but not someone else\'s', () => {
      mount({ entries: [entry({ id: 'mine', user_id: 'me', minutes: 10 }), entry({ id: 'theirs', user_id: 'other', minutes: 20, author: { full_name: 'Other' } })] })
      expect(screen.getByRole('button', { name: 'Remove 10m entry' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Remove 20m entry' })).toBeNull()
    })

    it('an admin can remove anyone\'s entry', () => {
      mount({ myRole: 'admin', entries: [entry({ user_id: 'other', minutes: 20 })] })
      expect(screen.getByRole('button', { name: 'Remove 20m entry' })).toBeInTheDocument()
    })
  })

  it('removing an entry calls the server and refreshes; a failure toasts', async () => {
    const { onChanged } = mount({ entries: [entry({ id: 'mine', minutes: 10 })] })
    fireEvent.click(screen.getByRole('button', { name: 'Remove 10m entry' }))
    await waitFor(() => expect(deleteTimeEntry).toHaveBeenCalledWith('mine', 'p1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())

    deleteTimeEntry.mockResolvedValue({ success: false, error: { message: 'You can only remove your own time entries' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove 10m entry' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You can only remove your own time entries'))
  })

  it('breaks time down by person once more than one person has logged', () => {
    mount({ entries: [
      entry({ id: 'a', user_id: 'me', minutes: 30, author: { full_name: 'Amy' } }),
      entry({ id: 'b', user_id: 'bo', minutes: 90, author: { full_name: 'Bo' } }),
    ] })
    const list = screen.getByRole('list', { name: 'Time by person' })
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Bo · 1h 30m', 'Amy · 30m'])
  })

  it('does not show the per-person breakdown for a single person', () => {
    mount({ entries: [entry()] })
    expect(screen.queryByRole('list', { name: 'Time by person' })).toBeNull()
  })
})
