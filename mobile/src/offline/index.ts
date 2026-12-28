/**
 * Runs the offline copy for the signed-in user: opens it, keeps it in step with
 * the server whenever there is signal, and tells the UI how that is going.
 */
import { randomUUID } from 'expo-crypto';
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { db } from '@/lib/supabase';

import { remote } from './remote';
import { Replica, type Issue } from './replica';
import { eraseStorage, openStorage } from './storage';
import { SyncEngine, type SyncOutcome } from './sync';
import { FRIEND_TABLES, LIVE_TABLES } from './tables';

export type SyncStatus = {
  online: boolean;
  syncing: boolean;
  /** Changes on this phone the server doesn't have yet. */
  pending: number;
  issues: Issue[];
  /** False until the first full download on this phone. */
  ready: boolean;
  syncedAt: string | null;
  /** Why the last sync failed; null when it worked. */
  error: string | null;
};

type Running = { userId: string; replica: Replica; engine: SyncEngine; dispose: () => void };

const IDLE: SyncStatus = { online: true, syncing: false, pending: 0, issues: [], ready: false, syncedAt: null, error: null };
const REFRESH_EVERY_MS = 2 * 60_000;
const MAX_RETRY_MS = 60_000;

let running: Running | null = null;
let status: SyncStatus = IDLE;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
const statusListeners = new Set<() => void>();
const dataListeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const l of Array.from(statusListeners)) l();
}

/** The signed-in user's data on this phone. */
export function local(): Replica {
  if (!running) throw new Error('No one is signed in');
  return running.replica;
}

export function me(): string {
  if (!running) throw new Error('No one is signed in');
  return running.userId;
}

/** Empty when signed out, so a screen that is closing can still render. */
export const pendingChanges = () => running?.replica.pending ?? [];

export const newId = () => randomUUID();

/** Exchange changes with the server now. Resolves when done or when there is no signal. */
export async function syncNow(tables: string[] | 'all' = 'all'): Promise<SyncOutcome> {
  const session = running;
  if (!session) return { ok: false, error: { kind: 'retry', message: 'Not signed in' } };
  clearTimeout(retryTimer);
  setStatus({ syncing: true });
  const outcome = await session.engine
    .sync(tables)
    .catch((e: unknown): SyncOutcome => ({ ok: false, error: { kind: 'fault', message: e instanceof Error ? e.message : 'Sync failed' } }));
  if (running !== session) return outcome;
  setStatus({ syncing: false, error: outcome.ok ? null : outcome.error.message });
  if (outcome.ok) {
    failures = 0;
  } else {
    failures += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void syncNow(), Math.min(MAX_RETRY_MS, 2000 * 2 ** (failures - 1)));
  }
  return outcome;
}

/** Open `userId`'s copy (instantly, from disk) and start syncing it. Safe to call again. */
export function startOffline(userId: string) {
  if (running?.userId === userId) return;
  stopOffline();
  const { storage, close } = openStorage(userId);
  const replica = new Replica(storage);
  const engine = new SyncEngine(replica, remote);

  const readStatus = () => ({
    pending: replica.pending.length,
    issues: replica.issues,
    ready: replica.syncedAt !== null,
    syncedAt: replica.syncedAt,
  });
  let lastSeq = replica.pending.at(-1)?.seq ?? 0;
  const unsubscribe = replica.subscribe(() => {
    setStatus(readStatus());
    for (const l of Array.from(dataListeners)) l();
    const newest = replica.pending.at(-1)?.seq ?? 0;
    if (newest > lastSeq) {
      lastSeq = newest;
      void syncNow([]);
    }
  });

  const network = Network.addNetworkStateListener(({ isConnected }) => {
    const online = isConnected !== false;
    const regained = online && !status.online;
    setStatus({ online });
    if (regained) {
      failures = 0;
      void syncNow();
    }
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') void syncNow();
  });
  const interval = setInterval(() => {
    if (AppState.currentState === 'active') void syncNow();
  }, REFRESH_EVERY_MS);

  // Live changes: a change says which table moved; the fetch goes through RLS as usual.
  const moved = new Set<string>();
  let liveTimer: ReturnType<typeof setTimeout> | undefined;
  let channel = db.channel(`live:${userId}`);
  for (const table of LIVE_TABLES) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
      moved.add(table);
      if (table === 'notifications') for (const t of FRIEND_TABLES) moved.add(t);
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => {
        const tables = Array.from(moved);
        moved.clear();
        void syncNow(tables);
      }, 400);
    });
  }
  channel.subscribe();

  running = {
    userId,
    replica,
    engine,
    dispose: () => {
      engine.stop();
      unsubscribe();
      network.remove();
      appState.remove();
      clearInterval(interval);
      clearTimeout(liveTimer);
      clearTimeout(retryTimer);
      void db.removeChannel(channel);
      close();
    },
  };
  failures = 0;
  setStatus({ ...IDLE, ...readStatus() });
  void Network.getNetworkStateAsync()
    .then(({ isConnected }) => setStatus({ online: isConnected !== false }))
    .catch(() => undefined);
  void syncNow();
}

/** Close the copy. `erase` also deletes it from the phone, including anything not uploaded. */
export function stopOffline({ erase = false } = {}) {
  if (!running) return;
  const { userId, dispose } = running;
  running = null;
  dispose();
  if (erase) eraseStorage(userId);
  setStatus(IDLE);
}

export function subscribeToData(listener: () => void): () => void {
  dataListeners.add(listener);
  return () => dataListeners.delete(listener);
}

function subscribeToStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export const getSyncStatus = () => status;

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeToStatus, getSyncStatus, getSyncStatus);
}
