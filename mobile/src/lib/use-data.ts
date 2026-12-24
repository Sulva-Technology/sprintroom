import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Result } from '@/api/result';
import { explainOnlineError } from '@/core/online';
import { getSyncStatus, subscribeToData, syncNow, useSyncStatus } from '@/offline';

type Loaded<T> = { key: string; data: T | undefined; error: string | null };

/**
 * Load data and keep it current.
 *
 * By default `loader` reads the phone's own copy, and runs again whenever that
 * copy changes: a local edit, a sync, or a live change from a teammate. Pass
 * `remote: true` for the few lists only the server has; those load when the
 * screen gains focus, the app returns, or the signal does.
 */
export function useData<T>(key: string | null, loader: () => Promise<Result<T>>, { remote = false } = {}) {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { ready, online, error: syncError } = useSyncStatus();
  const usable = remote || ready;
  const loaderRef = useRef(loader);
  const keyRef = useRef(key);
  useLayoutEffect(() => {
    loaderRef.current = loader;
    keyRef.current = key;
  });

  const fetchNow = useCallback(async () => {
    const forKey = keyRef.current;
    if (!forKey || (!remote && !getSyncStatus().ready)) return;
    let res: Result<T>;
    try {
      res = await loaderRef.current();
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : 'Something went wrong' };
    }
    // Drop answers for a key we have since moved away from (e.g. a workspace switch).
    if (keyRef.current !== forKey) return;
    setLoaded((prev) =>
      res.ok
        ? { key: forKey, data: res.data, error: null }
        : { key: forKey, data: prev?.key === forKey ? prev.data : undefined, error: res.error },
    );
  }, [remote]);

  const reload = useCallback(async () => {
    setRefreshing(true);
    if (!remote) await syncNow();
    await fetchNow();
    setRefreshing(false);
  }, [fetchNow, remote]);

  useEffect(() => {
    if (key && usable) void fetchNow();
  }, [key, usable, fetchNow]);

  useEffect(() => {
    if (!key || remote) return;
    return subscribeToData(() => void fetchNow());
  }, [key, remote, fetchNow]);

  useEffect(() => {
    if (!key || !remote || !online) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void fetchNow();
    });
    return () => sub.remove();
  }, [key, remote, online, fetchNow]);

  // Time-based lists (today, overdue) also refresh when the screen comes back.
  useFocusEffect(
    useCallback(() => {
      if (key && online !== null) void fetchNow();
    }, [key, online, fetchNow]),
  );

  const current = loaded && loaded.key === key ? loaded : null;
  const firstSyncFailed = !usable && syncError ? explainOnlineError(syncError) : null;

  const setData = useCallback(
    (next: T) => {
      if (key) setLoaded({ key, data: next, error: null });
    },
    [key],
  );

  return {
    data: current?.data,
    error: current?.error ?? firstSyncFailed,
    loading: Boolean(key) && !current && !firstSyncFailed,
    refreshing,
    reload,
    setData,
  };
}
