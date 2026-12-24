import { deleteDatabaseSync, openDatabaseSync } from 'expo-sqlite';

import type { ReplicaStorage } from './replica';
import { createSqlStorage } from './sql-storage';

const fileName = (userId: string) => `sprintroom-${userId}.db`;

/** One database file per account, so two people sharing a phone never see each other's data. */
export function openStorage(userId: string): { storage: ReplicaStorage; close: () => void } {
  const db = openDatabaseSync(fileName(userId));
  return {
    storage: createSqlStorage({
      exec: (sql) => db.execSync(sql),
      run: (sql, params) => void db.runSync(sql, params),
      all: <T,>(sql: string) => db.getAllSync<T>(sql),
    }),
    close: () => db.closeSync(),
  };
}

export function eraseStorage(userId: string) {
  deleteDatabaseSync(fileName(userId));
}
