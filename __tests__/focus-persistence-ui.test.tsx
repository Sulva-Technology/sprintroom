import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

const toastError = vi.fn()
const toastWarning = vi.fn()
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), warning: (...a: unknown[]) => toastWarning(...a), success: vi.fn() } }))

const actions = {
  incrementDistraction: vi.fn(),
  cancelFocusSession: vi.fn(),
  completeFocusSession: vi.fn(),
  pauseFocusSession: vi.fn(),
  resumeFocusSession: vi.fn(),
  stopFocusClock: vi.fn(),
}
vi.mock('@/app/actions/focus', () => ({
  incrementDistraction: (...a: unknown[]) => actions.incrementDistraction(...a),
  cancelFocusSession: (...a: unknown[]) => actions.cancelFocusSession(...a),
  completeFocusSession: (...a: unknown[]) => actions.completeFocusSession(...a),
  pauseFocusSession: (...a: unknown[]) => actions.pauseFocusSession(...a),
  resumeFocusSession: (...a: unknown[]) => actions.resumeFocusSession(...a),
  stopFocusClock: (...a: unknown[]) => actions.stopFocusClock(...a),
}))
vi.mock('@/hooks/use-focus-sound', () => ({ useFocusSound: () => ({ soundEnabled: false, toggleSound: vi.fn(), playSound: vi.fn() }) }))
vi.mock('@/hooks/use-focus-notifications', () => ({ useFocusNotifications: () => ({ notificationsEnabled: false, toggleNotifications: vi.fn(), showNotification: vi.fn(), isSupported: false }) }))
vi.mock('@/hooks/use-ticking', () => ({ useTicking: () => ({ tickEnabled: false, toggleTick: vi.fn() }) }))
vi.mock('@/hooks/use-document-picture-in-picture', () => ({
  useDocumentPictureInPicture: () => ({ isSupported: false, isOpen: false, openPopout: vi.fn(), closePopout: vi.fn(), popoutWindow: null }),
}))
vi.mock('@/lib/offline/sync-queue', () => ({ addToSyncQueue: vi.fn() }))

// Capture the note form's props so the test can see what the page would send on save.
let formProps: any = null
vi.mock('@/components/focus/complete-focus-form', () => ({
  CompleteFocusForm: (props: unknown) => { formProps = props; return <div data-testid="complete-form" /> },
}))

import { FocusTimer } from '@/components/focus/focus-timer'
import { FocusTubeProvider } from '@/components/focus/focus-tube-provider'

const startedAt = () => new Date(Date.now() - 2 * 60 * 1000).toISOString() // 2 minutes into a 25-minute session

beforeEach(() => {
  for (const f of Object.values(actions)) f.mockReset()
  actions.pauseFocusSession.mockResolvedValue({ success: true })
  actions.resumeFocusSession.mockResolvedValue({ success: true })
  actions.incrementDistraction.mockResolvedValue({ success: true })
  actions.stopFocusClock.mockResolvedValue({ success: true, actualSeconds: 120 })
  toastError.mockReset(); toastWarning.mockReset()
  formProps = null
  Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
})

const timer = (over: Record<string, unknown> = {}) =>
  render(<FocusTimer sessionId="s1" startedAt={startedAt()} durationMinutes={25} distractionsCount={0} {...over} />)

describe('full-page timer: failures never leave the screen disagreeing with the server', () => {
  it('pausing works and calls the server', async () => {
    timer()
    fireEvent.click(screen.getByRole('button', { name: /^Pause$/ }))
    expect(await screen.findByRole('button', { name: /^Resume$/ })).toBeInTheDocument()
    await waitFor(() => expect(actions.pauseFocusSession).toHaveBeenCalledWith('s1'))
  })

  it('REGRESSION: a failed pause used to leave a paused screen (or crash the page); it now rolls back and says so', async () => {
    actions.pauseFocusSession.mockRejectedValue(new Error('network down'))
    timer()
    fireEvent.click(screen.getByRole('button', { name: /^Pause$/ }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not pause the session'))
    expect(await screen.findByRole('button', { name: /^Pause$/ })).toBeInTheDocument() // back to running
    expect(screen.queryByText('Paused')).toBeNull()
  })

  it('a refused pause (returned failure) also rolls back', async () => {
    actions.pauseFocusSession.mockResolvedValue({ success: false, error: 'Session is not running' })
    timer()
    fireEvent.click(screen.getByRole('button', { name: /^Pause$/ }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Session is not running'))
    expect(await screen.findByRole('button', { name: /^Pause$/ })).toBeInTheDocument()
  })

  it('a failed resume stays paused (the server still thinks it is paused)', async () => {
    actions.resumeFocusSession.mockRejectedValue(new Error('x'))
    timer({ pausedAt: new Date(Date.now() - 30_000).toISOString() })
    fireEvent.click(screen.getByRole('button', { name: /^Resume$/ }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not resume the session'))
    expect(await screen.findByRole('button', { name: /^Resume$/ })).toBeInTheDocument()
  })

  it('pausing offline is refused with a message instead of silently drifting from the server', () => {
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
    timer()
    fireEvent.click(screen.getByRole('button', { name: /^Pause$/ }))
    expect(toastError).toHaveBeenCalledWith('Pausing needs a connection')
    expect(actions.pauseFocusSession).not.toHaveBeenCalled()
  })

  it('a failed distraction count is reverted and reported', async () => {
    actions.incrementDistraction.mockRejectedValue(new Error('x'))
    timer()
    fireEvent.click(screen.getByRole('button', { name: /Distracted/ }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not record the distraction'))
    await waitFor(() => expect(screen.queryByText('1')).toBeNull())
  })
})

describe('End early records the time worked, and it survives closing the page', () => {
  it('stops the clock on the server, shows what was worked, and hands that to the note form', async () => {
    timer()
    fireEvent.click(screen.getByRole('button', { name: /End early/ }))
    expect(await screen.findByText('Session stopped')).toBeInTheDocument()
    expect(screen.getByText(/You worked 2 min/)).toBeInTheDocument()
    await waitFor(() => expect(actions.stopFocusClock).toHaveBeenCalledWith('s1'))
    expect(formProps.actualSeconds).toBeGreaterThanOrEqual(119)
    expect(formProps.actualSeconds).toBeLessThanOrEqual(125)
  })

  it('REOPENING the page after End early (without writing the note) shows the stopped session, not a running clock', () => {
    timer({ actualSeconds: 300 })
    expect(screen.getByText('Session stopped')).toBeInTheDocument()
    expect(screen.getByText(/You worked 5 min/)).toBeInTheDocument()
    expect(formProps.actualSeconds).toBe(300)
    expect(screen.queryByRole('button', { name: /^Pause$/ })).toBeNull()
  })

  it('a full-length session says "Focus Complete", not "stopped"', async () => {
    timer({ startedAt: new Date(Date.now() - 26 * 60 * 1000).toISOString() })
    // The real clock is read after mount (so server and client markup match), so completion appears one tick later.
    expect(await screen.findByText('Focus Complete')).toBeInTheDocument()
    expect(screen.queryByText('Session stopped')).toBeNull()
  })

  it('if the stop time cannot be saved the person is told, and can still save their note', async () => {
    actions.stopFocusClock.mockRejectedValue(new Error('x'))
    timer()
    fireEvent.click(screen.getByRole('button', { name: /End early/ }))
    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith(expect.stringMatching(/recorded when you save your note/)))
    expect(screen.getByTestId('complete-form')).toBeInTheDocument()
  })
})

// ------------------------------------------------------------------ the persistent tube, across tabs and sleep
let realtimeHandler: ((payload: unknown) => void) | null = null
let activeRowsForReconcile: { id: string }[] = []
let fullRow: any
const removeChannel = vi.fn()
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: () => ({
      on: (_evt: string, _cfg: unknown, cb: (p: unknown) => void) => { realtimeHandler = cb; return { subscribe: () => ({}) } },
    }),
    removeChannel: (...a: unknown[]) => removeChannel(...a),
    from: () => {
      const q: any = {
        select: (cols: string) => { q.cols = cols; return q },
        eq: () => q,
        order: () => q,
        limit: async () => ({ data: activeRowsForReconcile }),
        single: async () => ({ data: fullRow }),
      }
      return q
    },
  }),
}))
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const sessionRow = (over: Record<string, unknown> = {}) => ({
  id: 's1', status: 'active', started_at: startedAt(), duration_minutes: 25, task_title: 'Write spec', project_name: 'P', project_id: 'p1',
  paused_at: null, total_paused_seconds: 0, actual_seconds: null, distractions_count: 0, workspace_id: 'w', tasks: { title: 'Write spec', project_id: 'p1', projects: { name: 'P' } }, ...over,
})

describe('the timer follows the session everywhere it is open', () => {
  beforeEach(() => { realtimeHandler = null; activeRowsForReconcile = []; fullRow = null; removeChannel.mockReset(); refresh.mockReset() })

  it('is visible on load from the server-fetched session (this is what makes it survive closing the browser)', () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    expect(screen.getByRole('button', { name: 'Expand focus timer' })).toBeInTheDocument()
    expect(screen.getByText('Write spec')).toBeInTheDocument()
  })

  it('shows nothing when no session is running', () => {
    const { container } = render(<FocusTubeProvider initialSession={null} userId="u1" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('REGRESSION: finishing the session in another tab removes the timer here (it used to keep ticking forever)', async () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    expect(realtimeHandler).not.toBeNull()
    await act(async () => { realtimeHandler!({ eventType: 'UPDATE', new: { id: 's1', status: 'completed' } }) })
    expect(screen.queryByRole('button', { name: 'Expand focus timer' })).toBeNull()
  })

  it('a different session ending does not remove this one', async () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    await act(async () => { realtimeHandler!({ eventType: 'UPDATE', new: { id: 'other', status: 'completed' } }) })
    expect(screen.getByRole('button', { name: 'Expand focus timer' })).toBeInTheDocument()
  })

  it('End early in another tab flips this tab to finished without a refresh', async () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    expect(screen.queryByText('DONE')).toBeNull()
    expect(screen.queryByText('00:00')).toBeNull()
    fullRow = sessionRow({ actual_seconds: 120 })
    await act(async () => { realtimeHandler!({ eventType: 'UPDATE', new: { id: 's1', status: 'active' } }) })
    // A finished timer deliberately auto-expands to prompt for the note, so assert the settled state:
    // the expanded view showing a finished 00:00, not the transient "DONE" pill.
    expect(await screen.findByText('00:00')).toBeInTheDocument()
  })

  it('a new session started elsewhere appears here', async () => {
    render(<FocusTubeProvider initialSession={null} userId="u1" />)
    fullRow = sessionRow({ id: 's9', tasks: { title: 'Fresh task', project_id: 'p1', projects: { name: 'P' } } })
    await act(async () => { realtimeHandler!({ eventType: 'INSERT', new: { id: 's9', status: 'active' } }) })
    expect(await screen.findByText('Fresh task')).toBeInTheDocument()
  })

  it('after the laptop sleeps (events missed) coming back reconciles with the database: an ended session disappears', async () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    activeRowsForReconcile = [] // nothing is running any more
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Expand focus timer' })).toBeNull())
  })

  it('...and one that is still running stays', async () => {
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    activeRowsForReconcile = [{ id: 's1' }]
    fullRow = sessionRow()
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByRole('button', { name: 'Expand focus timer' })).toBeInTheDocument()
  })

  it('unsubscribes on unmount', () => {
    const { unmount } = render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    unmount()
    expect(removeChannel).toHaveBeenCalled()
  })
})

describe('the pill timer: pause is guarded the same way', () => {
  it('a failed pause from the floating timer rolls back and reports', async () => {
    actions.pauseFocusSession.mockRejectedValue(new Error('x'))
    realtimeHandler = null
    render(<FocusTubeProvider initialSession={sessionRow()} userId="u1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Expand focus timer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not pause the session'))
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument()
  })
})
