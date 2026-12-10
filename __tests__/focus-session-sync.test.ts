import { describe, expect, it } from 'vitest'
import { decideFocusSync } from '@/lib/focus/session-sync'

describe('decideFocusSync: what a change elsewhere means for this tab', () => {
  it('an active session appearing or changing is (re)loaded - covers start, pause, resume, stop', () => {
    expect(decideFocusSync(null, { eventType: 'INSERT', new: { id: 's1', status: 'active' } })).toEqual({ kind: 'load', id: 's1' })
    expect(decideFocusSync('s1', { eventType: 'UPDATE', new: { id: 's1', status: 'active' } })).toEqual({ kind: 'load', id: 's1' })
  })
  it.each(['completed', 'cancelled', 'abandoned'])('the session shown here ending as %s elsewhere removes the timer', (status) => {
    expect(decideFocusSync('s1', { eventType: 'UPDATE', new: { id: 's1', status } })).toEqual({ kind: 'clear' })
  })
  it('a different session ending does not disturb the one shown', () => {
    expect(decideFocusSync('s1', { eventType: 'UPDATE', new: { id: 's2', status: 'completed' } })).toEqual({ kind: 'ignore' })
  })
  it('an ended session with nothing shown is ignored', () => {
    expect(decideFocusSync(null, { eventType: 'UPDATE', new: { id: 's1', status: 'completed' } })).toEqual({ kind: 'ignore' })
  })
  it('deleting the shown session clears it; deleting another does not', () => {
    expect(decideFocusSync('s1', { eventType: 'DELETE', old: { id: 's1' } })).toEqual({ kind: 'clear' })
    expect(decideFocusSync('s1', { eventType: 'DELETE', old: { id: 'zzz' } })).toEqual({ kind: 'ignore' })
  })
  it('a malformed payload is ignored rather than crashing the layout', () => {
    expect(decideFocusSync('s1', {})).toEqual({ kind: 'ignore' })
    expect(decideFocusSync('s1', { eventType: 'UPDATE', new: null })).toEqual({ kind: 'ignore' })
  })
})
