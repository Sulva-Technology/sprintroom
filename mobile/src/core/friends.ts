/**
 * Friends who keep each other accountable.
 *
 * The web copy (lib/friends.ts) and the phone copy (mobile/src/core/friends.ts)
 * are the same but for one import: change one, copy it over the other
 * (__tests__/friends.test.ts compares them).
 */
import type { Habit } from '@/core/habits'

export type NoteKind = 'cheer' | 'nudge'
export type FriendNote = { from_id: string; to_id: string; kind: NoteKind; body: string; note_date: string; created_at: string }

export type FriendCard = {
  /** The friendship, for leaving. */
  id: string
  friendId: string
  name: string
  promise: string | null
  /** Only what they chose to share. */
  habits: Habit[]
  cheeredToday: boolean
  nudgedToday: boolean
  /** The latest thing they sent me, if it is from the last two days. */
  lastNote: { kind: NoteKind; body: string } | null
}

export const PROMISE_MAX = 300
export const NOTE_MAX = 200

export const firstName = (name: string) => name.trim().split(/[\s@]+/)[0] || 'Your friend'

/** `slipping` has missed twice or more in a row on something: the moment a friend matters most. */
export type FriendState = 'none' | 'rest' | 'slipping' | 'open' | 'done'

export function friendState(habits: Habit[]): FriendState {
  if (habits.length === 0) return 'none'
  if (slipping(habits)) return 'slipping'
  const due = habits.filter((h) => h.todayId)
  if (due.length === 0) return 'rest'
  return due.every((h) => h.doneToday) ? 'done' : 'open'
}

/** The habit they have let go longest, unless it was picked up again today. */
export function slipping(habits: Habit[]): Habit | null {
  const down = habits.filter((h) => h.misses >= 2 && !h.doneToday)
  return down.length === 0 ? null : down.reduce((a, b) => (b.misses > a.misses ? b : a))
}

/** One line about their day. */
export function friendLine(name: string, habits: Habit[]): string {
  const who = firstName(name)
  const due = habits.filter((h) => h.todayId)
  const done = due.filter((h) => h.doneToday).length
  switch (friendState(habits)) {
    case 'none':
      return `${who} hasn't shared a habit yet`
    case 'slipping': {
      const h = slipping(habits)!
      return `${who} missed ${h.title} ${h.misses} times in a row. A kind word helps.`
    }
    case 'rest':
      return `Nothing planned for ${who} today`
    case 'done':
      return due.length === 1 ? `${who} did it today` : `${who} did all ${due.length} today`
    case 'open':
      return `${who} has done ${done} of ${due.length} today`
  }
}

/** What a one-tap cheer or nudge says. Friends can write their own words instead. */
export function defaultNote(kind: NoteKind, habits: Habit[]): string {
  if (kind === 'cheer') {
    const best = habits.filter((h) => h.streak >= 2).sort((a, b) => b.streak - a.streak)[0]
    return best ? `${best.title}, ${best.streak} in a row. Proud of you!` : 'Proud of you. Keep going!'
  }
  const open = slipping(habits.filter((h) => h.todayId)) ?? habits.find((h) => h.todayId && !h.doneToday)
  return open ? `Still time for ${open.title} today. Even two minutes counts.` : 'Thinking of you. One small step today?'
}

/** People who need a word first, then the rest by name. */
export function sortFriends<T extends Pick<FriendCard, 'habits' | 'name'>>(friends: T[]): T[] {
  const first = (f: T) => (friendState(f.habits) === 'slipping' ? 0 : 1)
  return [...friends].sort((a, b) => first(a) - first(b) || a.name.localeCompare(b.name))
}

/** Which of today's notes I already sent, and the latest one they sent me. `now` is a timestamp. */
export function noteState(notes: FriendNote[], me: string, friendId: string, todayKey: string, now: number) {
  const sent = notes.filter((n) => n.from_id === me && n.to_id === friendId && n.note_date.slice(0, 10) === todayKey)
  const latest = notes
    .filter((n) => n.from_id === friendId && n.to_id === me && now - Date.parse(n.created_at) < 2 * 86_400_000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
  return {
    cheeredToday: sent.some((n) => n.kind === 'cheer'),
    nudgedToday: sent.some((n) => n.kind === 'nudge'),
    lastNote: latest ? { kind: latest.kind, body: latest.body } : null,
  }
}

/** The message that goes out with a code. */
export function inviteText(code: string, link?: string): string {
  return `Let's keep each other accountable on SprintRoom. ${link ? `Open ${link} or type` : 'Open Friends and type'} my code: ${code}. It works once, for 7 days.`
}

/** The database answers this way until its friends update has been run. */
export function friendsNotReady(error: { code?: string; message: string }): boolean {
  return ['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703'].includes(error.code ?? '')
}
export const NOT_READY = 'Friends needs a small database update first. Run the friends migration, then try again.'
