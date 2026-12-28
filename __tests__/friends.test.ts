import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultNote, firstName, friendLine, friendsNotReady, friendState, noteState, sortFriends, type FriendNote } from '@/lib/friends'
import type { Habit } from '@/lib/habits'
import { buildMessages } from '../supabase/functions/send-mobile-push/messages'

const habit = (over: Partial<Habit> = {}): Habit => ({
  key: 'r::Read', title: 'Read', todayId: 'd1', doneToday: false, streak: 0, best: 0, misses: 0, chain: [], ...over,
})

describe('how a friend is doing', () => {
  it('counts today', () => {
    const habits = [habit({ doneToday: true }), habit({ title: 'Run' }), habit({ title: 'Rest day', todayId: null })]
    expect(friendState(habits)).toBe('open')
    expect(friendLine('Ada Obi', habits)).toBe('Ada has done 1 of 2 today')
    expect(friendLine('Ada Obi', [habit({ doneToday: true })])).toBe('Ada did it today')
    expect(friendLine('Ada Obi', [habit({ todayId: null })])).toBe('Nothing planned for Ada today')
    expect(friendLine('Ada Obi', [])).toBe("Ada hasn't shared a habit yet")
  })

  it('raises a second miss in a row, not a first', () => {
    expect(friendState([habit({ misses: 1 })])).toBe('open')
    expect(friendLine('Ada', [habit({ misses: 1 }), habit({ title: 'Run', misses: 3 })])).toBe('Ada missed Run 3 times in a row. A kind word helps.')
    // Back on it today: nothing to raise.
    expect(friendState([habit({ misses: 2, doneToday: true })])).toBe('done')
  })

  it('puts whoever needs a word first', () => {
    const list = [{ name: 'Zed', habits: [habit({ misses: 2 })] }, { name: 'Ben', habits: [] }, { name: 'Ada', habits: [] }]
    expect(sortFriends(list).map((f) => f.name)).toEqual(['Zed', 'Ada', 'Ben'])
  })

  it('never shows a whole email as a first name', () => {
    expect(firstName('ben.k@example.com')).toBe('ben.k')
    expect(firstName('  ')).toBe('Your friend')
  })
})

describe('cheers and nudges', () => {
  it('writes about something real', () => {
    expect(defaultNote('cheer', [habit({ streak: 3 }), habit({ title: 'Run', streak: 9 })])).toBe('Run, 9 in a row. Proud of you!')
    expect(defaultNote('nudge', [habit(), habit({ title: 'Run', misses: 2 })])).toContain('Run')
    expect(defaultNote('nudge', [habit({ doneToday: true })])).toBe('Thinking of you. One small step today?')
  })

  const now = Date.parse('2026-12-28T10:00:00Z')
  const note = (over: Partial<FriendNote>): FriendNote => ({
    from_id: 'me', to_id: 'ada', kind: 'cheer', body: 'x', note_date: '2026-12-28', created_at: '2026-12-28T09:00:00Z', ...over,
  })

  it('allows each once a day, per friend', () => {
    const notes = [note({}), note({ kind: 'nudge', note_date: '2026-12-27' }), note({ kind: 'nudge', to_id: 'ben' })]
    expect(noteState(notes, 'me', 'ada', '2026-12-28', now)).toMatchObject({ cheeredToday: true, nudgedToday: false })
  })

  it('shows their latest word for two days', () => {
    const theirs = [
      note({ from_id: 'ada', to_id: 'me', body: 'older', created_at: '2026-12-27T09:00:00Z' }),
      note({ from_id: 'ada', to_id: 'me', body: 'newest', kind: 'nudge' }),
      note({ from_id: 'ben', to_id: 'me', body: 'not ada' }),
    ]
    expect(noteState(theirs, 'me', 'ada', '2026-12-28', now).lastNote).toEqual({ kind: 'nudge', body: 'newest' })
    expect(noteState(theirs, 'me', 'ada', '2026-12-31', now + 4 * 86_400_000).lastNote).toBeNull()
  })

  it('pushes to the Friends screen', () => {
    const [message] = buildMessages(
      [{ id: 'n', user_id: 'ada', type: 'nudge', body: 'Still time', task_id: null, actor_id: 'ben' }],
      [{ user_id: 'ada', token: 't' }], new Map([['ben', 'Ben']]), new Map(),
    )
    expect(message).toMatchObject({ title: 'Ben nudged you', body: 'Still time', data: { url: '/friends' } })
  })
})

it('knows a missing database update from an ordinary error', () => {
  expect(friendsNotReady({ code: 'PGRST202', message: '' })).toBe(true)
  expect(friendsNotReady({ code: 'P0001', message: 'That is your own code.' })).toBe(false)
})

it('is the same on the web and the phone', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  expect(read('mobile/src/core/friends.ts')).toBe(read('lib/friends.ts').replace("'@/lib/habits'", "'@/core/habits'"))
})
