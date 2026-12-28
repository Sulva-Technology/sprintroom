'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { habitsFrom } from '@/lib/weekly-rhythm'
import { HISTORY_DAYS, shiftDay, type HabitLog, type HabitRow } from '@/lib/habits'
import { dateKeyInTimeZone } from '@/lib/tasks/my-day'
import { friendsNotReady, NOT_READY, NOTE_MAX, noteState, PROMISE_MAX, sortFriends, type FriendCard, type FriendNote } from '@/lib/friends'

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const no = (error: { code?: string; message: string }) => ({
  success: false as const,
  error: friendsNotReady(error) ? NOT_READY : error.message,
})
const BAD = { success: false as const, error: 'Invalid input' }

async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return { supabase, user }
}

function refresh() {
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/friends')
}

export type FriendsPage = { friends: FriendCard[]; myPromise: string | null; ready: boolean }

/**
 * My friends and what they share with me. `friend_habits` and
 * `friend_habit_logs` are views that hold nothing a friend didn't share.
 */
export async function getFriends(): Promise<FriendsPage> {
  const { supabase, user } = await signedIn()
  const empty: FriendsPage = { friends: [], myPromise: null, ready: true }
  if (!user) return empty

  const { data: pairs, error } = await supabase.from('friendships').select('id, user_id, friend_id')
  if (error) {
    if (friendsNotReady(error)) return { ...empty, ready: false }
    console.error('Error fetching friends:', error)
    return empty
  }
  const people = pairs.map((p) => ({ id: p.id as string, friendId: (p.user_id === user.id ? p.friend_id : p.user_id) as string }))
  const ids = people.map((p) => p.friendId)

  const now = new Date()
  const oldest = shiftDay(now.toISOString().slice(0, 10), -HISTORY_DAYS)
  const [profiles, promises, habits, notes, logs] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, timezone').in('id', [user.id, ...ids]),
    supabase.from('friend_promises').select('user_id, body'),
    supabase.from('friend_habits').select('id, user_id, template_id, title, day_of_week, created_at').order('created_at'),
    supabase.from('friend_notes').select('from_id, to_id, kind, body, note_date, created_at').gte('created_at', new Date(now.getTime() - 3 * 86_400_000).toISOString()),
    allLogs(supabase, ids.length > 0 ? oldest : null),
  ])

  const promiseOf = (id: string) => promises.data?.find((p) => p.user_id === id)?.body ?? null
  const profileOf = (id: string) => profiles.data?.find((p) => p.id === id)
  const myDay = dateKeyInTimeZone(now, profileOf(user.id)?.timezone)

  const friends = people.map(({ id, friendId }): FriendCard => {
    const profile = profileOf(friendId)
    const rows = (habits.data ?? []).filter((h) => h.user_id === friendId)
    const rhythms = Array.from(new Set(rows.map((r) => r.template_id as string)), (templateId) => ({
      id: templateId,
      weekly_rhythm_tasks: rows.filter((r) => r.template_id === templateId) as HabitRow[],
    }))
    return {
      id,
      friendId,
      name: profile?.full_name || profile?.email || 'Your friend',
      promise: promiseOf(friendId),
      // Their day, in their time zone.
      habits: habitsFrom(rhythms, logs, dateKeyInTimeZone(now, profile?.timezone), profile?.timezone),
      ...noteState((notes.data ?? []) as FriendNote[], user.id, friendId, myDay, now.getTime()),
    }
  })
  return { friends: sortFriends(friends), myPromise: promiseOf(user.id), ready: true }
}

/** The API returns at most 1000 rows a page. */
async function allLogs(supabase: Awaited<ReturnType<typeof createClient>>, since: string | null): Promise<HabitLog[]> {
  const PAGE = 1000
  const logs: HabitLog[] = []
  if (!since) return logs
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('friend_habit_logs')
      .select('rhythm_task_id, completed_at')
      .gte('completed_at', since)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return logs
    logs.push(...data)
    if (data.length < PAGE) return logs
  }
}

export async function createFriendCode(): Promise<Result<{ code: string }>> {
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { data, error } = await supabase.rpc('create_friend_code')
  return error ? no(error) : { success: true, code: data as string }
}

export async function joinFriend(code: string): Promise<Result> {
  if (!z.string().trim().min(1).max(40).safeParse(code).success) return { success: false, error: 'Type the code your friend sent you.' }
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { error } = await supabase.rpc('join_friend', { p_code: code })
  if (error) return no(error)
  refresh()
  return { success: true }
}

export async function leaveFriend(friendshipId: string): Promise<Result> {
  if (!z.string().uuid().safeParse(friendshipId).success) return BAD
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId)
  if (error) return no(error)
  refresh()
  return { success: true }
}

const noteSchema = z.object({
  friendId: z.string().uuid(),
  kind: z.enum(['cheer', 'nudge']),
  body: z.string().trim().min(1).max(NOTE_MAX),
})

/** One cheer and one nudge per friend per day. A second one the same day changes nothing. */
export async function sendFriendNote(input: z.input<typeof noteSchema>): Promise<Result> {
  const parsed = noteSchema.safeParse(input)
  if (!parsed.success) return BAD
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', user.id).single()
  const { friendId, kind, body } = parsed.data
  const { error } = await supabase
    .from('friend_notes')
    .insert({ from_id: user.id, to_id: friendId, kind, body, note_date: dateKeyInTimeZone(new Date(), profile?.timezone) })
  if (error && error.code !== '23505') return error.code === '42501' ? { success: false, error: 'You are no longer friends.' } : no(error)
  refresh()
  return { success: true }
}

/** An empty promise takes it down. */
export async function savePromise(body: string): Promise<Result> {
  const parsed = z.string().trim().max(PROMISE_MAX).safeParse(body)
  if (!parsed.success) return BAD
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { error } = parsed.data
    ? await supabase.from('friend_promises').upsert({ user_id: user.id, body: parsed.data }, { onConflict: 'user_id' })
    : await supabase.from('friend_promises').delete().eq('user_id', user.id)
  if (error) return no(error)
  refresh()
  return { success: true }
}

/** Share or hide one habit, every weekday of it at once. */
export async function setHabitShared(templateId: string, title: string, shared: boolean): Promise<Result> {
  if (!z.object({ templateId: z.string().uuid(), title: z.string().min(1), shared: z.boolean() }).safeParse({ templateId, title, shared }).success) return BAD
  const { supabase, user } = await signedIn()
  if (!user) return { success: false, error: 'Not authenticated' }
  const { data, error } = await supabase
    .from('weekly_rhythm_tasks')
    .update({ shared })
    .eq('template_id', templateId)
    .eq('title', title)
    .select('id')
  if (error) return no(error)
  if (data.length === 0) return { success: false, error: 'Habit not found' }
  refresh()
  return { success: true }
}
