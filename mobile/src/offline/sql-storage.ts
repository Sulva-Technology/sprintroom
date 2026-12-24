/** Replica storage on SQLite. The driver is passed in, so tests run the same SQL in Node. */
import type { Op, ReplicaStorage, Row } from './replica';

export interface SqlDriver {
  exec(sql: string): void;
  run(sql: string, params: (string | number)[]): void;
  all<T>(sql: string): T[];
}

export function createSqlStorage(db: SqlDriver): ReplicaStorage {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS rows (tbl TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (tbl, id)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ops (seq INTEGER PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  const atomically = (work: () => void) => {
    db.exec('BEGIN');
    try {
      work();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return {
    load: () => ({
      rows: db.all<{ tbl: string; json: string }>('SELECT tbl, json FROM rows').map((r) => ({ table: r.tbl, row: JSON.parse(r.json) as Row })),
      ops: db.all<{ json: string }>('SELECT json FROM ops ORDER BY seq').map((r) => JSON.parse(r.json) as Op),
      meta: Object.fromEntries(db.all<{ key: string; value: string }>('SELECT key, value FROM meta').map((m) => [m.key, m.value])),
    }),
    writeRows: (table, put, remove) =>
      atomically(() => {
        for (const row of put) db.run('INSERT OR REPLACE INTO rows (tbl, id, json) VALUES (?, ?, ?)', [table, row.id, JSON.stringify(row)]);
        for (const id of remove) db.run('DELETE FROM rows WHERE tbl = ? AND id = ?', [table, id]);
      }),
    putOp: (op) => db.run('INSERT OR REPLACE INTO ops (seq, json) VALUES (?, ?)', [op.seq, JSON.stringify(op)]),
    removeOps: (seqs) =>
      atomically(() => {
        for (const seq of seqs) db.run('DELETE FROM ops WHERE seq = ?', [seq]);
      }),
    setMeta: (key, value) => db.run('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, value]),
  };
}
