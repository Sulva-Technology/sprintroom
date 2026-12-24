import { beforeEach, expect, it, vi } from 'vitest';

import { Replica, type Op, type Row } from '@/offline/replica';

import { cancelFocusSession, completeFocusSession, extendFocusSession, getActiveFocusSession, pauseFocusSession, resumeFocusSession, startFocusSession } from '../focus';
import { listHabits, saveRhythm, setRhythmDone } from '../rhythms';
import { deleteTask, markBlocked, quickAddTask, updateTaskStatus } from '../tasks';

const phone = vi.hoisted(() => ({ replica: null as unknown as Replica, ids: 0 }));
vi.mock('@/offline', () => ({
  local: () => phone.replica,
  me: () => 'u1',
  newId: () => `id-${++phone.ids}`,
  syncNow: async () => ({ ok: false }),
}));

function open(role: string) {
  const row = (table: string, r: Row) => ({ table, row: r });
  const rows = [
    row('workspace_members', { id: 'm', workspace_id: 'w', user_id: 'u1', role }),
    row('projects', { id: 'p', workspace_id: 'w', name: 'General', created_at: '2026-01-01T00:00:00Z' }),
    row('tasks', { id: 't', title: 'Write', status: 'today', project_id: 'p', workspace_id: 'w', created_by: 'u2', completed_pomodoros: 0 }),
  ];
  phone.replica = new Replica({
    load: () => ({ rows, ops: [] as Op[], meta: {} }),
    writeRows: () => undefined,
    putOp: () => undefined,
    removeOps: () => undefined,
    setMeta: () => undefined,
  });
}
const sent = (table: string) => phone.replica.pending.filter((o) => o.table === table);

beforeEach(() => open('member'));

it('runs a whole focus session with no server and sends it as one finished row', async () => {
  const started = await startFocusSession({ userId: 'u1', workspaceId: 'w', durationMinutes: 25, taskId: 't' });
  if (!started.ok) throw new Error(started.error);
  const session = started.data;
  expect(session).toMatchObject({ task_title: 'Write', project_name: 'General', paused_at: null });
  expect((await pauseFocusSession(session)).ok).toBe(true);
  // Values come from the phone's copy, not the caller's stale object.
  expect((await resumeFocusSession(session)).ok).toBe(true);
  expect((await completeFocusSession(session, 'Done', true)).ok).toBe(true);
  expect((await completeFocusSession(session, 'Again', true)).ok).toBe(true);
  expect((await cancelFocusSession(session)).ok).toBe(true);

  expect(sent('focus_sessions')).toHaveLength(1);
  expect(sent('focus_sessions')[0]).toMatchObject({ kind: 'insert', values: { status: 'completed', progress_note: 'Done' } });
  // The database counts the pomodoro itself; sending it would count it twice.
  expect(sent('tasks').map((o) => o.values)).toEqual([{ status: 'doing' }]);
  expect(phone.replica.get('tasks', 't')).toMatchObject({ status: 'doing', completed_pomodoros: 1 });
  expect(sent('task_activity').map((o) => o.values.type)).toEqual(['focus_session_started', 'focus_session_completed']);
  expect(await getActiveFocusSession('u1')).toEqual({ ok: true, data: null });
});

it('abandons a session left running for three hours', async () => {
  await startFocusSession({ userId: 'u1', workspaceId: 'w', durationMinutes: 25 });
  sent('focus_sessions')[0].values.started_at = new Date(Date.now() - 4 * 3600_000).toISOString();
  phone.replica.insert('tasks', { id: 'x', title: 'x' }, 'x');
  expect(await getActiveFocusSession('u1')).toEqual({ ok: true, data: null });
});

it('adds a task the way the web does, without the columns the database fills in', async () => {
  const res = await quickAddTask('  Call bank ', 'w', 'u1', 'Africa/Lagos');
  expect(res.ok).toBe(true);
  const { values } = sent('tasks')[0];
  expect(values).toMatchObject({ title: 'Call bank', status: 'today', owner_id: 'u1', created_by: 'u1', project_id: 'p' });
  expect(values).not.toHaveProperty('workspace_id');
  expect(values).not.toHaveProperty('user_id');
});

it('clears the blocked reason once a task moves on, as the database will', async () => {
  await markBlocked('t', ' Waiting ');
  expect(phone.replica.get('tasks', 't')).toMatchObject({ status: 'blocked', blocked_reason: 'Waiting' });
  await updateTaskStatus('t', 'doing');
  expect(phone.replica.get('tasks', 't')).toMatchObject({ status: 'doing', blocked_reason: null });
});

it('refuses at once what the server would refuse later', async () => {
  // A member can't delete someone else's task.
  expect((await deleteTask('t')).ok).toBe(false);
  open('viewer');
  expect((await updateTaskStatus('t', 'done')).ok).toBe(false);
  expect((await quickAddTask('x', 'w', 'u1', null)).ok).toBe(false);
  expect((await startFocusSession({ userId: 'u1', workspaceId: 'w', durationMinutes: 25 })).ok).toBe(false);
  expect(phone.replica.pending).toHaveLength(0);
});

it('turns a two-minute start into a full session without counting the time away', async () => {
  const started = await startFocusSession({ userId: 'u1', workspaceId: 'w', durationMinutes: 2 });
  if (!started.ok) throw new Error(started.error);
  // Two minutes ran out, then ten more passed before "Keep going".
  sent('focus_sessions')[0].values.started_at = new Date(Date.now() - 12 * 60_000).toISOString();
  phone.replica.insert('tasks', { id: 'x', title: 'x' }, 'x');
  expect(await extendFocusSession(started.data)).toMatchObject({ ok: true, data: { duration_minutes: 25, total_paused_seconds: 600 } });
  await cancelFocusSession(started.data);
  expect(await extendFocusSession(started.data)).toMatchObject({ ok: false });
});

it('builds a streak with no signal and keeps it when the habit is renamed', async () => {
  const daily = { days: [0, 1, 2, 3, 4, 5, 6], reminder: '' };
  await saveRhythm({ existing: null, workspaceId: 'w', name: 'Morning', lines: [{ title: 'Write', ...daily }] }, 'u1');
  const today = '2026-12-24';
  const habit = async () => {
    const res = await listHabits('u1', today);
    if (!res.ok) throw new Error(res.error);
    return { rhythm: res.data[0].rhythm, ...res.data[0].habits[0] };
  };
  const { rhythm } = await habit();
  for (const date of ['2026-12-22', '2026-12-23', today]) {
    const row = rhythm.tasks.find((t) => t.day_of_week === new Date(`${date}T00:00:00Z`).getUTCDay())!;
    await setRhythmDone('u1', row.id, date, true);
  }
  expect(await habit()).toMatchObject({ title: 'Write', streak: 3, doneToday: true });
  await saveRhythm({ existing: rhythm, workspaceId: 'w', name: 'Morning', lines: [{ title: 'Write one page', was: 'Write', ...daily }] }, 'u1');
  expect(await habit()).toMatchObject({ title: 'Write one page', streak: 3, doneToday: true });
});
