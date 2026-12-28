/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';

import { Replica, type Row } from '../replica';
import { createSqlStorage, type SqlDriver } from '../sql-storage';
import { SyncEngine, type Remote, type RemoteError, type RemoteResult } from '../sync';

const driver = (db: DatabaseSync): SqlDriver => ({
  exec: (sql) => db.exec(sql),
  run: (sql, params) => void db.prepare(sql).run(...params),
  all: <T,>(sql: string) => db.prepare(sql).all() as T[],
});

/** An in-memory server with switches for the ways a real one lets you down. */
class FakeServer implements Remote {
  tables: Record<string, Map<string, Row>> = {};
  online = true;
  calls: string[] = [];
  /** Commit the next insert, then "lose signal" before answering. */
  dropNextReply = false;
  refuse: (table: string, kind: string, values: Record<string, unknown>) => RemoteError | 'hidden' | null = () => null;
  beforeFetch: (() => void) | null = null;
  /** Tables a later migration adds and this server doesn't have. */
  missing = new Set<string>();

  t(name: string) {
    return (this.tables[name] ??= new Map());
  }
  seed(table: string, ...rows: Row[]) {
    for (const r of rows) this.t(table).set(r.id, r);
  }
  private gate(): RemoteError | null {
    return this.online ? null : { kind: 'retry', message: 'offline' };
  }
  async fetchAll({ name }: { name: string }): Promise<RemoteResult<Row[]>> {
    const e = this.gate();
    if (e) return { error: e };
    if (this.missing.has(name)) return { error: { kind: 'rejected', code: 'PGRST205', message: `Could not find the table 'public.${name}'` } };
    const data = Array.from(this.t(name).values()).map((r) => ({ ...r }));
    if (name === 'tasks') this.beforeFetch?.();
    return { data };
  }
  async find(table: string, match: Record<string, unknown>): Promise<RemoteResult<Row | null>> {
    const e = this.gate();
    if (e) return { error: e };
    return { data: Array.from(this.t(table).values()).find((r) => Object.keys(match).every((k) => r[k] === match[k])) ?? null };
  }
  async insert(table: string, values: Record<string, unknown>): Promise<RemoteResult<Row | null>> {
    const e = this.gate() ?? this.refuse(table, 'insert', values);
    if (e && e !== 'hidden') return { error: e };
    this.calls.push(`insert ${table}`);
    const row = values as Row;
    const rows = Array.from(this.t(table).values());
    const clash =
      this.t(table).has(row.id) ||
      (table === 'weekly_rhythm_logs' && rows.some((r) => r.rhythm_task_id === row.rhythm_task_id && r.completed_at === row.completed_at)) ||
      (table === 'cycles' && rows.some((r) => r.starts_on === row.starts_on)) ||
      (table === 'focus_sessions' && row.status === 'active' && rows.some((r) => r.status === 'active'));
    if (clash) return { error: { kind: 'rejected', code: '23505', message: 'duplicate' } };
    this.t(table).set(row.id, { ...row, from: 'server' });
    if (this.dropNextReply) {
      this.dropNextReply = false;
      return { error: { kind: 'retry', message: 'connection lost' } };
    }
    return { data: this.t(table).get(row.id)! };
  }
  async update(table: string, id: string, values: Record<string, unknown>): Promise<RemoteResult<Row | null>> {
    const e = this.gate() ?? this.refuse(table, 'update', values);
    if (e === 'hidden') return { data: null };
    if (e) return { error: e };
    this.calls.push(`update ${table}`);
    const row = this.t(table).get(id);
    if (!row) return { data: null };
    const next = { ...row, ...values } as Row;
    this.t(table).set(id, next);
    return { data: next };
  }
  async remove(table: string, id: string): Promise<RemoteResult<Row | null>> {
    const e = this.gate() ?? this.refuse(table, 'delete', {});
    if (e === 'hidden') return { data: null };
    if (e) return { error: e };
    const row = this.t(table).get(id) ?? null;
    this.t(table).delete(id);
    return { data: row };
  }
}

let db: DatabaseSync;
let replica: Replica;
let server: FakeServer;
let engine: SyncEngine;
const reopen = () => {
  replica = new Replica(createSqlStorage(driver(db)));
  engine = new SyncEngine(replica, server);
};
const titles = () => replica.all<{ title: string }>('tasks').map((t) => t.title).sort();

beforeEach(async () => {
  db = new DatabaseSync(':memory:');
  server = new FakeServer();
  server.seed('projects', { id: 'p1', name: 'General' });
  server.seed('tasks', { id: 't1', title: 'One', status: 'today', project_id: 'p1', completed_pomodoros: 0 });
  reopen();
  await engine.sync();
});

describe('working offline', () => {
  it('reads, creates, edits and deletes with no signal, and survives the app being killed', async () => {
    server.online = false;
    replica.insert('tasks', { id: 't2', title: 'Two', status: 'today', project_id: 'p1' }, 'Two', { workspace_id: 'w1' });
    replica.update('tasks', 't2', { title: 'Two edited' }, 'Two');
    replica.remove('tasks', 't1', 'One');
    expect(titles()).toEqual(['Two edited']);
    expect(replica.get('tasks', 't2')?.workspace_id).toBe('w1');
    expect(await engine.sync()).toMatchObject({ ok: false, error: { kind: 'retry' } });

    reopen();
    expect(titles()).toEqual(['Two edited']);
    expect(replica.pending).toHaveLength(3);

    server.online = true;
    expect(await engine.sync()).toEqual({ ok: true });
    expect(replica.pending).toHaveLength(0);
    expect(Array.from(server.t('tasks').values()).map((t) => t.title)).toEqual(['Two edited']);
    // Values the server works out itself are never sent to it.
    expect(server.t('tasks').get('t2')).not.toHaveProperty('workspace_id');
  });

  it('keeps everything on the phone when a sync fails', async () => {
    server.online = false;
    await engine.sync();
    expect(titles()).toEqual(['One']);
    expect(replica.syncedAt).not.toBeNull();
  });

  it('hides everything a deleted project takes with it', () => {
    replica.insert('task_comments', { id: 'c1', task_id: 't1', content: 'hi' }, 'Comment');
    replica.remove('projects', 'p1', 'General');
    expect(titles()).toEqual([]);
    expect(replica.all('task_comments')).toEqual([]);
  });

  it('counts a finished focus session once, before and after it uploads', async () => {
    replica.insert('focus_sessions', { id: 'f1', user_id: 'u', task_id: 't1', status: 'active' }, 'Focus');
    replica.update('focus_sessions', 'f1', { status: 'completed' }, 'Focus');
    expect(replica.get('tasks', 't1')?.completed_pomodoros).toBe(1);
  });
});

describe('uploading', () => {
  it('never creates a duplicate when the reply is lost', async () => {
    server.dropNextReply = true;
    replica.insert('tasks', { id: 't2', title: 'Two', project_id: 'p1' }, 'Two');
    expect((await engine.sync()).ok).toBe(false);
    expect(replica.pending).toHaveLength(1);
    expect((await engine.sync()).ok).toBe(true);
    expect(server.t('tasks').size).toBe(2);
    expect(replica.issues).toEqual([]);
  });

  it('sends changes in the order they were made', async () => {
    server.calls = [];
    replica.insert('projects', { id: 'p2', name: 'New' }, 'New');
    replica.insert('tasks', { id: 't2', title: 'In it', project_id: 'p2' }, 'In it');
    replica.insert('task_comments', { id: 'c1', task_id: 't2', content: 'x' }, 'Comment');
    await engine.sync();
    expect(server.calls).toEqual(['insert projects', 'insert tasks', 'insert task_comments']);
  });

  it('does not lose an edit made while a download is running', async () => {
    server.beforeFetch = () => {
      server.beforeFetch = null;
      replica.update('tasks', 't1', { title: 'Edited mid-sync' }, 'One');
    };
    await engine.sync();
    expect(titles()).toEqual(['Edited mid-sync']);
    await engine.sync();
    expect(server.t('tasks').get('t1')?.title).toBe('Edited mid-sync');
  });

  it('only sends the columns that changed, so teammates editing other fields are safe', async () => {
    replica.update('tasks', 't1', { status: 'doing' }, 'One');
    server.t('tasks').set('t1', { ...server.t('tasks').get('t1')!, title: 'Renamed on the web' });
    await engine.sync();
    expect(replica.get('tasks', 't1')).toMatchObject({ status: 'doing', title: 'Renamed on the web' });
  });
});

describe('when the server says no', () => {
  it('puts the old value back, explains, and carries on with the rest', async () => {
    server.refuse = (_t, kind, v) => (kind === 'update' && v.title === 'Nope' ? 'hidden' : null);
    replica.update('tasks', 't1', { title: 'Nope' }, 'Task "One"');
    replica.insert('tasks', { id: 't2', title: 'Two', project_id: 'p1' }, 'Two');
    expect((await engine.sync()).ok).toBe(true);
    expect(titles()).toEqual(['One', 'Two']);
    expect(replica.issues).toMatchObject([{ label: 'Task "One"', message: expect.stringMatching(/permission/) }]);
  });

  it('drops comments on a task that was refused, but only the cycle of a task whose cycle was', async () => {
    server.refuse = (table, _k, v) =>
      table === 'cycles' || v.title === 'Bad' ? { kind: 'rejected', code: '42501', message: 'rls' } : null;
    replica.insert('cycles', { id: 'cy', starts_on: '2026-12-24' }, 'Cycle');
    replica.insert('tasks', { id: 'good', title: 'Good', project_id: 'p1', cycle_id: 'cy' }, 'Good');
    replica.insert('tasks', { id: 'bad', title: 'Bad', project_id: 'p1' }, 'Bad');
    replica.insert('task_comments', { id: 'c1', task_id: 'bad', content: 'x' }, 'Comment');
    await engine.sync();
    expect(replica.pending).toHaveLength(0);
    expect(server.t('tasks').get('good')?.cycle_id).toBeNull();
    expect(server.t('task_comments').size).toBe(0);
    expect(replica.issues.map((i) => i.label)).toEqual(['Bad', 'Cycle']);
  });

  it('lets the user try a refused change again', async () => {
    server.refuse = () => ({ kind: 'rejected', message: 'no' });
    replica.insert('tasks', { id: 't2', title: 'Two', project_id: 'p1' }, 'Two');
    await engine.sync();
    server.refuse = () => null;
    replica.retryIssue(replica.issues[0].id);
    await engine.sync();
    expect(titles()).toEqual(['One', 'Two']);
    expect(replica.issues).toEqual([]);
  });

  it('says so when a teammate deleted the task meanwhile', async () => {
    server.t('tasks').delete('t1');
    replica.update('tasks', 't1', { title: 'x' }, 'One');
    await engine.sync();
    expect(replica.issues[0].message).toMatch(/deleted/);
    expect(titles()).toEqual([]);
  });

  it('retries server faults, then sets the change aside so it cannot block the queue', async () => {
    server.refuse = (_t, _k, v) => (v.title === 'Boom' ? { kind: 'fault', message: '500' } : null);
    replica.update('tasks', 't1', { title: 'Boom' }, 'One');
    replica.insert('tasks', { id: 't2', title: 'Two', project_id: 'p1' }, 'Two');
    for (let i = 0; i < 5; i++) expect((await engine.sync()).ok).toBe(false);
    expect((await engine.sync()).ok).toBe(true);
    expect(server.t('tasks').has('t2')).toBe(true);
    expect(replica.issues).toHaveLength(1);
  });
});

describe('the same thing done in two places', () => {
  it('accepts a habit already ticked on the web', async () => {
    server.seed('weekly_rhythm_logs', { id: 'web', user_id: 'u', rhythm_task_id: 'r1', completed_at: '2026-12-24' });
    replica.insert('weekly_rhythm_logs', { id: 'phone', user_id: 'u', rhythm_task_id: 'r1', completed_at: '2026-12-24' }, 'Habit');
    await engine.sync();
    expect(replica.all('weekly_rhythm_logs').map((l) => l.id)).toEqual(['web']);
    expect(replica.issues).toEqual([]);
  });

  it('moves tasks onto the cycle a teammate started the same day', async () => {
    server.seed('cycles', { id: 'theirs', workspace_id: 'w', starts_on: '2026-12-24' });
    replica.insert('cycles', { id: 'mine', workspace_id: 'w', starts_on: '2026-12-24' }, 'Cycle');
    replica.update('tasks', 't1', { cycle_id: 'mine' }, 'One');
    await engine.sync();
    expect(server.t('tasks').get('t1')?.cycle_id).toBe('theirs');
  });

  it('keeps a session finished offline even though one is running on the web', async () => {
    server.seed('focus_sessions', { id: 'web', user_id: 'u', status: 'active' });
    replica.insert('focus_sessions', { id: 'f1', user_id: 'u', status: 'active' }, 'Focus');
    replica.update('focus_sessions', 'f1', { status: 'completed' }, 'Focus');
    await engine.sync();
    expect(server.t('focus_sessions').get('f1')?.status).toBe('completed');
    expect(server.t('focus_sessions').get('web')?.status).toBe('active');
  });

  it('ends the web session when one is running on the phone', async () => {
    server.seed('focus_sessions', { id: 'web', user_id: 'u', status: 'active' });
    replica.insert('focus_sessions', { id: 'f1', user_id: 'u', status: 'active' }, 'Focus');
    await engine.sync();
    expect(server.t('focus_sessions').get('f1')?.status).toBe('active');
    expect(server.t('focus_sessions').get('web')?.status).toBe('abandoned');
  });
});

it('keeps syncing everything else on a server without the friends update', async () => {
  for (const t of ['friendships', 'friend_promises', 'friend_notes', 'friend_habits', 'friend_habit_logs']) server.missing.add(t);
  server.seed('tasks', { id: 't2', title: 'Two', status: 'today', project_id: 'p1' });
  expect(await engine.sync()).toEqual({ ok: true });
  expect(titles()).toEqual(['One', 'Two']);
  expect(replica.all('friendships')).toEqual([]);
  // A table that has always existed going missing is a real fault, not an empty list.
  server.missing.add('tasks');
  expect((await engine.sync()).ok).toBe(false);
  expect(titles()).toEqual(['One', 'Two']);
});
