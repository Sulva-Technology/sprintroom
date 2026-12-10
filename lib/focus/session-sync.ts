/** Deciding what a realtime focus_sessions change means for the timer shown in THIS tab. Pure, so it is testable. */

export type FocusChange = {
  eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | string
  new?: { id?: string; status?: string } | null
  old?: { id?: string } | null
}

export type SyncDecision =
  | { kind: 'ignore' }
  /** The session this tab is showing is over (completed, cancelled, abandoned, deleted): remove the timer. */
  | { kind: 'clear' }
  /** An active session changed or appeared: reload its full row and show it. */
  | { kind: 'load'; id: string }

export function decideFocusSync(currentId: string | null, change: FocusChange): SyncDecision {
  if (change.eventType === 'DELETE') {
    return currentId && change.old?.id === currentId ? { kind: 'clear' } : { kind: 'ignore' }
  }
  const next = change.new
  if (!next?.id) return { kind: 'ignore' }
  if (next.status === 'active') return { kind: 'load', id: next.id }
  // Any other status for the session we are showing means it has ended somewhere else.
  return currentId && next.id === currentId ? { kind: 'clear' } : { kind: 'ignore' }
}
