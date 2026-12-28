/**
 * Moves changes both ways: first every pending change up, in the order it was
 * made, then the server's rows down. Upload and download never overlap, so a
 * download can't bring back a value the phone has just replaced.
 *
 * No React Native imports here: this file is unit tested in Node.
 */
import type { Op, Replica, Row } from './replica';
import { NATURAL_KEYS, SYNCED_TABLES, type TableSpec } from './tables';

export type RemoteError = {
  /** `retry`: no signal, timeout, expired login. `fault`: server error. `rejected`: the answer is no. */
  kind: 'retry' | 'fault' | 'rejected';
  code?: string;
  message: string;
};
export type RemoteResult<T> = { data: T; error?: undefined } | { data?: undefined; error: RemoteError };

export interface Remote {
  /** Every table read or write below must fail with `retry` rather than run signed out. */
  fetchAll(table: TableSpec): Promise<RemoteResult<Row[]>>;
  find(table: string, match: Record<string, unknown>): Promise<RemoteResult<Row | null>>;
  insert(table: string, values: Record<string, unknown>): Promise<RemoteResult<Row | null>>;
  /** Null data means no row matched: gone, or not allowed. */
  update(table: string, id: string, values: Record<string, unknown>): Promise<RemoteResult<Row | null>>;
  remove(table: string, id: string): Promise<RemoteResult<Row | null>>;
}

export type SyncOutcome = { ok: true } | { ok: false; error: RemoteError };

/** Give up on one change after this many server errors, so it can't block the rest forever. */
const MAX_FAULTS = 6;

/** PostgREST's and Postgres's words for a table that isn't there. */
const NO_SUCH_TABLE = new Set(['PGRST205', '42P01']);

const DENIED = "You don't have permission to change this.";
const GONE = 'It was deleted by someone else.';

export class SyncEngine {
  private running: Promise<SyncOutcome> | null = null;
  private wanted: Set<string> | 'all' | null = null;
  private stopped = false;

  constructor(
    private replica: Replica,
    private remote: Remote,
  ) {}

  stop() {
    this.stopped = true;
  }

  /** Sync now. Calls during a run are folded into one follow-up run. */
  sync(tables: string[] | 'all' = 'all'): Promise<SyncOutcome> {
    if (tables === 'all' || this.wanted === 'all') this.wanted = 'all';
    else this.wanted = new Set([...(this.wanted ?? []), ...tables]);
    this.running ??= this.loop().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async loop(): Promise<SyncOutcome> {
    let outcome: SyncOutcome = { ok: true };
    while (this.wanted && !this.stopped) {
      const wanted = this.wanted;
      this.wanted = null;
      const pushed = await this.push();
      if (!pushed.ok) return pushed;
      // Triggers also touch tasks (pomodoro counts, workspace) when other tables change.
      if (wanted !== 'all' && pushed.touched.size > 0) for (const t of [...pushed.touched, 'tasks']) wanted.add(t);
      outcome = await this.pull(wanted);
      if (!outcome.ok) return outcome;
    }
    return outcome;
  }

  private async push(): Promise<{ ok: true; touched: Set<string> } | { ok: false; error: RemoteError }> {
    const touched = new Set<string>();
    while (this.replica.pending.length > 0 && !this.stopped) {
      const op = this.replica.pending[0];
      this.replica.setInFlight(op);
      const error = await this.send(op);
      this.replica.setInFlight(null);
      if (error) return { ok: false, error };
      touched.add(op.table);
    }
    return { ok: true, touched };
  }

  /** Settle one change. Returns an error only when it should be tried again later. */
  private async send(op: Op): Promise<RemoteError | null> {
    const res =
      op.kind === 'insert'
        ? await this.remote.insert(op.table, op.values)
        : op.kind === 'update'
          ? await this.remote.update(op.table, op.id, op.values)
          : await this.remote.remove(op.table, op.id);
    if (this.stopped) return { kind: 'retry', message: 'Stopped' };

    if (!res.error) {
      if (res.data || op.kind === 'insert') {
        this.replica.confirm(op, res.data);
        return null;
      }
      // Zero rows: row-level security hides the reason, so look.
      const seen = await this.remote.find(op.table, { id: op.id });
      if (seen.error) return this.failed(op, seen.error);
      if (seen.data) this.replica.reject(op, DENIED);
      else if (op.kind === 'delete') this.replica.confirm(op, null);
      else this.replica.reject(op, GONE);
      return null;
    }

    if (op.kind === 'insert' && res.error.code === '23505') return this.settleDuplicate(op, res.error);
    return this.failed(op, res.error);
  }

  private async settleDuplicate(op: Op, original: RemoteError): Promise<RemoteError | null> {
    // Sent before, but the phone lost signal before hearing back.
    const mine = await this.remote.find(op.table, { id: op.id });
    if (mine.error) return this.failed(op, mine.error);
    if (mine.data) {
      this.replica.confirm(op, mine.data);
      return null;
    }
    const keys = NATURAL_KEYS[op.table];
    if (keys) {
      const twin = await this.remote.find(op.table, Object.fromEntries(keys.map((k) => [k, op.values[k]])));
      if (twin.error) return this.failed(op, twin.error);
      if (twin.data) {
        this.replica.remap(op, twin.data);
        return null;
      }
    }
    if (op.table === 'focus_sessions') {
      // One running session per person. The one on the phone in their hand wins.
      const other = await this.remote.find(op.table, { user_id: op.values.user_id, status: 'active' });
      if (other.error) return this.failed(op, other.error);
      if (other.data) {
        const ended = await this.remote.update(op.table, other.data.id, {
          status: 'abandoned',
          ended_at: new Date().toISOString(),
        });
        if (ended.error) return this.failed(op, ended.error);
        return null; // Still first in the queue: sent again on the next turn.
      }
    }
    return this.failed(op, original);
  }

  private failed(op: Op, error: RemoteError): RemoteError | null {
    if (error.kind === 'retry') return error;
    if (error.kind === 'fault' && this.replica.recordFault(op) < MAX_FAULTS) return error;
    this.replica.reject(op, error.code === '42501' ? DENIED : error.message);
    return null;
  }

  private async pull(wanted: Set<string> | 'all'): Promise<SyncOutcome> {
    const specs = SYNCED_TABLES.filter((t) => wanted === 'all' || wanted.has(t.name));
    const results = await Promise.all(
      specs.map(async (t): Promise<RemoteResult<Row[]>> => {
        const res = await this.remote.fetchAll(t);
        return t.optional && NO_SUCH_TABLE.has(res.error?.code ?? '') ? { data: [] } : res;
      }),
    );
    if (this.stopped) return { ok: true };
    const failed = results.find((r) => r.error)?.error;
    // All or nothing, so screens never mix old and new tables.
    if (failed) return { ok: false, error: failed };
    results.forEach((r, i) => this.replica.replaceTable(specs[i].name, r.data!));
    if (wanted === 'all') this.replica.markSynced(new Date().toISOString());
    return { ok: true };
  }
}
