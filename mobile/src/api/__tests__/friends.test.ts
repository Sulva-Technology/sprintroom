import { beforeEach, expect, it, vi } from 'vitest';

import { Replica, type Op, type Row } from '@/offline/replica';

import { getMySharing, leaveFriend, listFriends, savePromise, sendFriendNote, setHabitShared } from '../friends';
import { countUnread, listNotifications, markAllNotificationsRead } from '../inbox';

const phone = vi.hoisted(() => ({ replica: null as unknown as Replica, ids: 0 }));
vi.mock('@/lib/supabase', () => ({ db: {} }));
vi.mock('@/offline', () => ({
  local: () => phone.replica,
  me: () => 'u1',
  newId: () => `id-${++phone.ids}`,
  syncNow: async () => ({ ok: false }),
}));

const TODAY = new Date().toISOString().slice(0, 10);
const weekday = new Date(`${TODAY}T00:00:00Z`).getUTCDay();

/** `updated: false` is a server that has never had the friends migration. */
function open({ updated = true } = {}) {
  const row = (table: string, r: Row) => ({ table, row: r });
  const mine = (id: string, title: string, day: number): Row => ({
    id, template_id: 't1', title, day_of_week: day, created_at: '2026-01-01T00:00:00Z', ...(updated ? { shared: false } : {}),
  });
  phone.replica = new Replica({
    load: () => ({
      rows: [
        row('profiles', { id: 'u2', full_name: 'Ada Obi', email: 'a@x.test', timezone: 'UTC' }),
        row('friendships', { id: 'f', user_id: 'u2', friend_id: 'u1' }),
        row('friend_habits', { id: 'h', user_id: 'u2', template_id: 'ta', title: 'Read', day_of_week: weekday, created_at: '2026-01-01T00:00:00Z' }),
        row('friend_habit_logs', { id: 'l', user_id: 'u2', rhythm_task_id: 'h', completed_at: TODAY }),
        row('weekly_rhythm_templates', { id: 't1', user_id: 'u1', name: 'Mornings', created_at: '2026-01-01T00:00:00Z' }),
        row('weekly_rhythm_tasks', mine('a', 'Run', 1)),
        row('weekly_rhythm_tasks', mine('b', 'Run', 2)),
        row('weekly_rhythm_tasks', mine('c', 'Pray', 1)),
        row('notifications', { id: 'n1', user_id: 'u1', workspace_id: null, type: 'cheer', actor_id: 'u2', body: 'Go', read_at: null, created_at: '2026-12-01T00:00:00Z' }),
        row('notifications', { id: 'n2', user_id: 'u1', workspace_id: 'other', type: 'comment', read_at: null, created_at: '2026-12-01T00:00:00Z' }),
      ],
      ops: [] as Op[],
      meta: {},
    }),
    writeRows: () => undefined,
    putOp: () => undefined,
    removeOps: () => undefined,
    setMeta: () => undefined,
  });
}
const sent = (table: string) => phone.replica.pending.filter((o) => o.table === table);
const friends = async () => {
  const res = await listFriends('u1', TODAY);
  if (!res.ok) throw new Error(res.error);
  return res.data;
};

beforeEach(() => open());

it('shows a friend and their streak from the phone’s own copy', async () => {
  const [ada] = await friends();
  expect(ada).toMatchObject({ friendId: 'u2', name: 'Ada Obi', cheeredToday: false, nudgedToday: false });
  expect(ada.habits).toHaveLength(1);
  expect(ada.habits[0]).toMatchObject({ title: 'Read', doneToday: true, streak: 1 });
});

it('queues one cheer a day with no signal, without the time the server fills in', async () => {
  const cheer = { friendId: 'u2', name: 'Ada', kind: 'cheer' as const, body: ' Well done ', todayKey: TODAY };
  await sendFriendNote(cheer);
  await sendFriendNote(cheer);
  expect(sent('friend_notes').map((o) => o.values)).toEqual([
    { id: expect.any(String), from_id: 'u1', to_id: 'u2', kind: 'cheer', body: 'Well done', note_date: TODAY },
  ]);
  expect((await friends())[0]).toMatchObject({ cheeredToday: true, nudgedToday: false });
});

it('shares every weekday of one habit and nothing else', async () => {
  expect((await setHabitShared('t1', 'Run', true)).ok).toBe(true);
  expect(sent('weekly_rhythm_tasks').map((o) => [o.id, o.values])).toEqual([['a', { shared: true }], ['b', { shared: true }]]);
  const mine = await getMySharing('u1');
  expect(mine).toMatchObject({ ok: true, data: { habits: [{ title: 'Run', shared: true }, { title: 'Pray', shared: false }] } });
});

it('says so when the database has not had its friends update, and queues nothing', async () => {
  open({ updated: false });
  expect((await setHabitShared('t1', 'Run', true)).ok).toBe(false);
  expect(phone.replica.pending).toHaveLength(0);
});

it('writes, changes and takes down a promise', async () => {
  await savePromise('u1', 'Read daily');
  await savePromise('u1', 'Read daily or buy lunch');
  await savePromise('u1', '  ');
  expect(sent('friend_promises').map((o) => o.kind)).toEqual(['insert', 'update', 'delete']);
  expect(await getMySharing('u1')).toMatchObject({ data: { promise: '' } });
});

it('lets a friend go', async () => {
  await leaveFriend('f', 'Ada');
  expect(await friends()).toEqual([]);
  expect(sent('friendships')).toHaveLength(1);
});

it('puts friends’ words in the inbox of every workspace, and other workspaces’ items in none', async () => {
  expect(await countUnread('w')).toEqual({ ok: true, data: 1 });
  const list = await listNotifications('u1', 'w');
  expect(list.ok && list.data.map((n) => [n.id, n.actor_name])).toEqual([['n1', 'Ada Obi']]);
  await markAllNotificationsRead('u1', 'w');
  expect(sent('notifications').map((o) => o.id)).toEqual(['n1']);
});
