/** Browser stand-in for storage.ts, used for development and UI tests. The apps use SQLite. */
import type { Op, ReplicaStorage, Row } from './replica';

type Saved = { rows: Record<string, Record<string, Row>>; ops: Record<string, Op>; meta: Record<string, string> };

const keyFor = (userId: string) => `sprintroom.data.${userId}`;

export function openStorage(userId: string): { storage: ReplicaStorage; close: () => void } {
  const key = keyFor(userId);
  const saved: Saved = JSON.parse(localStorage.getItem(key) ?? '{"rows":{},"ops":{},"meta":{}}');
  const save = () => localStorage.setItem(key, JSON.stringify(saved));
  return {
    close: () => undefined,
    storage: {
      load: () => ({
        rows: Object.entries(saved.rows).flatMap(([table, rows]) => Object.values(rows).map((row) => ({ table, row }))),
        ops: Object.values(saved.ops),
        meta: { ...saved.meta },
      }),
      writeRows: (table, put, remove) => {
        const rows = (saved.rows[table] ??= {});
        for (const r of put) rows[r.id] = r;
        for (const id of remove) delete rows[id];
        save();
      },
      putOp: (op) => {
        saved.ops[op.seq] = { ...op };
        save();
      },
      removeOps: (seqs) => {
        for (const s of seqs) delete saved.ops[s];
        save();
      },
      setMeta: (k, value) => {
        saved.meta[k] = value;
        save();
      },
    },
  };
}

export function eraseStorage(userId: string) {
  localStorage.removeItem(keyFor(userId));
}
