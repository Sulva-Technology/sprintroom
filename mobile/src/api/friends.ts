/** Friends who keep each other accountable: app/actions/friends.ts on the web. */
import {
  friendsNotReady,
  NOT_READY,
  noteState,
  sortFriends,
  type FriendCard,
  type FriendNote,
  type NoteKind,
} from '@/core/friends';
import { buildHabits, type HabitLog, type HabitRow } from '@/core/habits';
import { dateKeyInTimeZone } from '@/core/tasks';
import { db } from '@/lib/supabase';
import { local, me, newId, syncNow } from '@/offline';
import { FRIEND_TABLES } from '@/offline/tables';

import { done, fail, failOnline, ok, oldestFirst, type Result } from './result';

type Pair = { id: string; user_id: string; friend_id: string };
type Profile = { id: string; full_name: string | null; email: string | null; timezone: string | null };
type SharedRow = HabitRow & { user_id: string; template_id: string };
type PromiseRow = { id: string; user_id: string; body: string };
type MyRow = { id: string; title: string; template_id: string; created_at?: string | null; shared?: boolean };

/** Friends with what they share. `todayKey` is my day; each friend is read on their own. */
export async function listFriends(userId: string, todayKey: string): Promise<Result<FriendCard[]>> {
  const now = new Date();
  const notes = local().all<FriendNote>('friend_notes');
  const logs = local().all<HabitLog>('friend_habit_logs');
  return ok(
    sortFriends(
      local()
        .all<Pair>('friendships')
        .map((pair): FriendCard => {
          const friendId = pair.user_id === userId ? pair.friend_id : pair.user_id;
          const profile = local().get<Profile>('profiles', friendId);
          const dayOf = (at: Date) => dateKeyInTimeZone(at, profile?.timezone);
          const rows = oldestFirst(local().where<SharedRow>('friend_habits', { user_id: friendId }), 'created_at');
          return {
            id: pair.id,
            friendId,
            name: profile?.full_name || profile?.email || 'Your friend',
            promise: promiseOf(friendId)?.body ?? null,
            habits: Array.from(new Set(rows.map((r) => r.template_id))).flatMap((id) =>
              buildHabits({ id, rows: rows.filter((r) => r.template_id === id) }, logs, dayOf(now), (iso) => dayOf(new Date(iso))),
            ),
            ...noteState(notes, userId, friendId, todayKey, now.getTime()),
          };
        }),
    ),
  );
}

const promiseOf = (userId: string) => local().where<PromiseRow>('friend_promises', { user_id: userId })[0];

export type MySharing = { habits: { templateId: string; title: string; shared: boolean }[]; promise: string };

export async function getMySharing(userId: string): Promise<Result<MySharing>> {
  const habits = oldestFirst(local().where<{ id: string; created_at: string }>('weekly_rhythm_templates', { user_id: userId }), 'created_at').flatMap(
    ({ id }) => {
      const rows = local().where<MyRow>('weekly_rhythm_tasks', { template_id: id });
      return Array.from(new Set(rows.map((r) => r.title)), (title) => ({
        templateId: id,
        title,
        shared: rows.some((r) => r.title === title && r.shared === true),
      }));
    },
  );
  return ok({ habits, promise: promiseOf(userId)?.body ?? '' });
}

/** Share or hide one habit, every weekday of it at once. */
export async function setHabitShared(templateId: string, title: string, shared: boolean): Promise<Result> {
  const rows = local().where<MyRow>('weekly_rhythm_tasks', { template_id: templateId, title });
  if (rows.length === 0) return fail('Habit not found');
  // A row the server has sent without the column: its friends update hasn't run.
  if (rows.some((r) => r.created_at && r.shared === undefined)) return fail(NOT_READY);
  for (const r of rows) local().update('weekly_rhythm_tasks', r.id, { shared }, `Sharing "${title}"`);
  return done;
}

/** An empty promise takes it down. */
export async function savePromise(userId: string, body: string): Promise<Result> {
  const text = body.trim();
  const saved = promiseOf(userId);
  const label = 'Your promise';
  if (!text) {
    if (saved) local().remove('friend_promises', saved.id, label);
  } else if (saved) {
    local().update('friend_promises', saved.id, { body: text }, label);
  } else {
    local().insert('friend_promises', { id: newId(), user_id: userId, body: text }, label);
  }
  return done;
}

/** One cheer and one nudge per friend per day. With no signal it goes out later. */
export async function sendFriendNote(input: { friendId: string; name: string; kind: NoteKind; body: string; todayKey: string }): Promise<Result> {
  const body = input.body.trim();
  if (!body) return fail('Write a word or two first');
  const key = { from_id: me(), to_id: input.friendId, kind: input.kind, note_date: input.todayKey };
  if (local().where('friend_notes', key).length > 0) return done;
  local().insert('friend_notes', { id: newId(), ...key, body }, `Your ${input.kind} to ${input.name}`, { created_at: new Date().toISOString() });
  return done;
}

export async function leaveFriend(friendshipId: string, name: string): Promise<Result> {
  local().remove('friendships', friendshipId, `Removing ${name}`);
  return done;
}

const refuse = (error: { code?: string; message: string }) => (friendsNotReady(error) ? fail(NOT_READY) : failOnline(error.message));

// Codes live on the server, so pairing up needs a connection.

export async function createFriendCode(): Promise<Result<string>> {
  const { data, error } = await db.rpc('create_friend_code');
  return error ? refuse(error) : ok(data as string);
}

export async function joinFriend(code: string): Promise<Result> {
  if (!code.trim()) return fail('Type the code your friend sent you.');
  const { error } = await db.rpc('join_friend', { p_code: code });
  if (error) return refuse(error);
  await syncNow([...FRIEND_TABLES, 'profiles']);
  return done;
}
