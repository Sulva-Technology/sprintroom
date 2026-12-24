/**
 * The phone's own copy of the user's data.
 *
 *   base   rows exactly as the server last sent them
 *   ops    changes made on this phone that the server hasn't confirmed yet
 *   view   base with ops applied on top: what every screen reads
 *
 * A write lands in `ops` and on disk before the screen updates, so it survives
 * the app being killed with no signal. When the server refuses a change, its op
 * is dropped and the view falls back to the server's version by itself.
 *
 * No React Native imports here: this file is unit tested in Node.
 */
import { CASCADES, HAS_UPDATED_AT, OPTIONAL_REFS } from './tables';

export type Row = Record<string, unknown> & { id: string };

export type Op = {
  seq: number;
  table: string;
  kind: 'insert' | 'update' | 'delete';
  id: string;
  /** Columns sent to the server. */
  values: Record<string, unknown>;
  /** Columns the server fills in itself; shown until it does, never sent. */
  local?: Record<string, unknown>;
  /** What the user would call this change, for "couldn't be saved" messages. */
  label: string;
  at: string;
  /** Server faults (5xx) seen so far. */
  faults?: number;
};

export type Issue = { id: string; label: string; message: string; at: string; op: Op };

export interface ReplicaStorage {
  load(): { rows: { table: string; row: Row }[]; ops: Op[]; meta: Record<string, string> };
  writeRows(table: string, put: Row[], remove: string[]): void;
  putOp(op: Op): void;
  removeOps(seqs: number[]): void;
  setMeta(key: string, value: string): void;
}

type Tables = Map<string, Map<string, Row>>;

const EMPTY: ReadonlyMap<string, Row> = new Map();

export class Replica {
  private base: Tables = new Map();
  private queue: Op[] = [];
  private meta: Record<string, string>;
  private viewCache: Tables | null = null;
  private listeners = new Set<() => void>();
  private notifyQueued = false;
  private nextSeq = 1;
  private inFlight: number | null = null;

  constructor(private storage: ReplicaStorage) {
    const { rows, ops, meta } = storage.load();
    for (const { table, row } of rows) this.baseTable(table).set(row.id, row);
    this.queue = ops.sort((a, b) => a.seq - b.seq);
    this.nextSeq = (this.queue.at(-1)?.seq ?? 0) + 1;
    this.meta = meta;
  }

  // Reading

  all<T = Row>(table: string): T[] {
    return Array.from((this.view().get(table) ?? EMPTY).values()) as T[];
  }

  where<T = Row>(table: string, match: Partial<Record<string, unknown>>): T[] {
    const keys = Object.keys(match);
    return this.all<Row>(table).filter((r) => keys.every((k) => r[k] === match[k])) as T[];
  }

  get<T = Row>(table: string, id: string | null | undefined): T | undefined {
    return id ? (this.view().get(table)?.get(id) as T | undefined) : undefined;
  }

  get pending(): readonly Op[] {
    return this.queue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Writing (always succeeds, online or not)

  insert(table: string, values: Record<string, unknown> & { id: string }, label: string, local?: Record<string, unknown>) {
    this.enqueue({ table, kind: 'insert', id: values.id, values, local, label });
  }

  /** False when the row isn't here, e.g. a teammate deleted it. */
  update(table: string, id: string, values: Record<string, unknown>, label: string): boolean {
    if (!this.get(table, id)) return false;
    // A session that starts and ends offline goes up as one finished row: two
    // steps would collide with a session running on the web. Other tables keep
    // separate steps because their UPDATE triggers stamp things INSERT doesn't.
    if (table === 'focus_sessions') {
      const insert = this.queue.find((o) => o.table === table && o.id === id && o.kind === 'insert');
      if (insert && insert.seq !== this.inFlight) {
        insert.values = { ...insert.values, ...values };
        this.storage.putOp(insert);
        this.changed();
        return true;
      }
    }
    this.enqueue({ table, kind: 'update', id, values, label });
    return true;
  }

  remove(table: string, id: string, label: string): boolean {
    if (!this.get(table, id)) return false;
    this.enqueue({ table, kind: 'delete', id, values: {}, label });
    return true;
  }

  private enqueue(op: Omit<Op, 'seq' | 'at'>) {
    const full: Op = { ...op, seq: this.nextSeq++, at: new Date().toISOString() };
    this.queue.push(full);
    this.storage.putOp(full);
    this.changed();
  }

  // Sync engine side

  setInFlight(op: Op | null) {
    this.inFlight = op?.seq ?? null;
  }

  /** The server accepted `op`; `row` is its version when it returned one. */
  confirm(op: Op, row: Row | null) {
    if (op.kind === 'delete') {
      const gone = this.cascade(this.base, op.table, op.id);
      for (const [table, ids] of gone) this.storage.writeRows(table, [], ids);
    } else if (row) {
      this.baseTable(op.table).set(row.id, row);
      this.storage.writeRows(op.table, [row], []);
    }
    this.dropOps([op.seq]);
  }

  /**
   * The server refused `op`. Later changes that only make sense with it go too
   * (edits to a row that was never created, comments on it), but a task whose
   * cycle was refused just loses the cycle.
   */
  reject(op: Op, message: string) {
    const dead = new Set([op.seq]);
    const missing = new Set(op.kind === 'insert' ? [op.id] : []);
    for (const later of this.queue) {
      if (later.seq <= op.seq || missing.size === 0) continue;
      if (missing.has(later.id)) {
        dead.add(later.seq);
        continue;
      }
      for (const [column, value] of Object.entries(later.values)) {
        if (typeof value !== 'string' || !missing.has(value)) continue;
        if (OPTIONAL_REFS.has(`${later.table}.${column}`)) {
          later.values = { ...later.values, [column]: null };
          this.storage.putOp(later);
        } else {
          dead.add(later.seq);
          if (later.kind === 'insert') missing.add(later.id);
        }
      }
    }
    this.dropOps([...dead]);
    this.saveIssues([{ id: `${op.seq}-${op.at}`, label: op.label, message, at: new Date().toISOString(), op }, ...this.issues].slice(0, 20));
  }

  /** The row already exists on the server under another id: point pending changes at that one. */
  remap(op: Op, existing: Row) {
    for (const later of this.queue) {
      if (later.seq <= op.seq) continue;
      const values = Object.fromEntries(
        Object.entries(later.values).map(([k, v]) => [k, v === op.id ? existing.id : v]),
      );
      const id = later.id === op.id ? existing.id : later.id;
      if (id !== later.id || JSON.stringify(values) !== JSON.stringify(later.values)) {
        later.id = id;
        later.values = values;
        this.storage.putOp(later);
      }
    }
    this.confirm(op, existing);
  }

  recordFault(op: Op): number {
    op.faults = (op.faults ?? 0) + 1;
    this.storage.putOp(op);
    return op.faults;
  }

  /** Replace a table with the server's current rows, writing only what changed. */
  replaceTable(table: string, rows: Row[]) {
    const current = this.baseTable(table);
    const next = new Map(rows.map((r) => [r.id, r]));
    const put = rows.filter((r) => JSON.stringify(current.get(r.id)) !== JSON.stringify(r));
    const remove = Array.from(current.keys()).filter((id) => !next.has(id));
    if (put.length === 0 && remove.length === 0) return;
    this.storage.writeRows(table, put, remove);
    this.base.set(table, next);
    this.changed();
  }

  // Issues and bookkeeping

  get issues(): Issue[] {
    return JSON.parse(this.meta.issues ?? '[]') as Issue[];
  }

  dismissIssue(id: string) {
    this.saveIssues(this.issues.filter((i) => i.id !== id));
  }

  retryIssue(id: string) {
    const issue = this.issues.find((i) => i.id === id);
    if (!issue) return;
    this.dismissIssue(id);
    const { table, kind, values, local, label } = issue.op;
    this.enqueue({ table, kind, id: issue.op.id, values, local, label });
  }

  /** When everything was last fetched, or null if this phone never finished a first sync. */
  get syncedAt(): string | null {
    return this.meta.syncedAt ?? null;
  }

  markSynced(at: string) {
    this.setMeta('syncedAt', at);
  }

  private saveIssues(issues: Issue[]) {
    this.setMeta('issues', JSON.stringify(issues));
  }

  private setMeta(key: string, value: string) {
    this.meta = { ...this.meta, [key]: value };
    this.storage.setMeta(key, value);
    this.changed();
  }

  private dropOps(seqs: number[]) {
    this.queue = this.queue.filter((o) => !seqs.includes(o.seq));
    this.storage.removeOps(seqs);
    this.changed();
  }

  private baseTable(table: string): Map<string, Row> {
    let t = this.base.get(table);
    if (!t) this.base.set(table, (t = new Map()));
    return t;
  }

  private changed() {
    this.viewCache = null;
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const l of Array.from(this.listeners)) l();
    });
  }

  private view(): Tables {
    if (this.viewCache) return this.viewCache;
    if (this.queue.length === 0) return (this.viewCache = this.base);
    const view: Tables = new Map(this.base);
    const owned = new Set<string>();
    const own = (table: string) => {
      if (!owned.has(table)) {
        view.set(table, new Map(view.get(table) ?? []));
        owned.add(table);
      }
      return view.get(table)!;
    };
    for (const op of this.queue) {
      if (op.kind === 'delete') {
        for (const table of [op.table, ...Object.keys(CASCADES)]) own(table);
        this.cascade(view, op.table, op.id);
        continue;
      }
      const rows = own(op.table);
      const before = rows.get(op.id);
      if (op.kind === 'update' && !before) continue;
      const after = { ...op.local, ...before, ...op.values, id: op.id } as Row;
      if (HAS_UPDATED_AT.has(op.table)) after.updated_at = op.at;
      if (op.kind === 'insert') after.created_at ??= op.at;
      // What the server's triggers will do, so the screen is right before it does.
      if (op.table === 'tasks' && after.status !== 'blocked') after.blocked_reason = null;
      if (op.table === 'focus_sessions' && after.status === 'completed' && before?.status !== 'completed') {
        const task = view.get('tasks')?.get(String(after.task_id));
        if (task) own('tasks').set(task.id, { ...task, completed_pomodoros: Number(task.completed_pomodoros ?? 0) + 1 });
      }
      rows.set(op.id, after);
    }
    return (this.viewCache = view);
  }

  /** Delete a row and everything the database would delete with it. Returns the ids removed per table. */
  private cascade(tables: Tables, table: string, id: string): Map<string, string[]> {
    const gone = new Map<string, string[]>();
    const visit = (t: string, rowId: string) => {
      if (!tables.get(t)?.delete(rowId)) return;
      gone.set(t, [...(gone.get(t) ?? []), rowId]);
      for (const [child, columns] of Object.entries(CASCADES)) {
        for (const [column, parent] of Object.entries(columns)) {
          if (parent !== t) continue;
          for (const row of Array.from(tables.get(child)?.values() ?? [])) {
            if (row[column] === rowId) visit(child, row.id);
          }
        }
      }
    };
    visit(table, id);
    return gone;
  }
}
