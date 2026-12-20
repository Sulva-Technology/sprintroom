import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Result } from '@/api/tasks';
import { supabase } from '@/lib/supabase';

export type LiveTable = { table: string; filter?: string };

type Loaded<T> = { key: string; data: T | undefined; error: string | null };

/**
 * Load data, reload it when the screen regains focus or the app returns to the
 * foreground, and (optionally) when Supabase Realtime reports a change to one
 * of `live` tables. Realtime respects RLS, so only rows the user may read arrive.
 */
export function useData<T>(key: string | null, loader: () => Promise<Result<T>>, live: LiveTable[] = []) {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loaderRef = useRef(loader);
  const keyRef = useRef(key);
  useLayoutEffect(() => {
    loaderRef.current = loader;
    keyRef.current = key;
  });

  const fetchNow = useCallback(async () => {
    const forKey = keyRef.current;
    if (!forKey) return;
    const res = await loaderRef.current();
    // Drop answers for a key we have since moved away from (e.g. a workspace switch).
    if (keyRef.current !== forKey) return;
    setLoaded((prev) =>
      res.ok
        ? { key: forKey, data: res.data, error: null }
        : { key: forKey, data: prev?.key === forKey ? prev.data : undefined, error: res.error },
    );
  }, []);

  const reload = useCallback(async () => {
    setRefreshing(true);
    await fetchNow();
    setRefreshing(false);
  }, [fetchNow]);

  useEffect(() => {
    if (key) void fetchNow();
  }, [key, fetchNow]);

  useFocusEffect(
    useCallback(() => {
      if (key) void fetchNow();
    }, [key, fetchNow]),
  );

  useEffect(() => {
    if (!key) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void fetchNow();
    });
    return () => sub.remove();
  }, [key, fetchNow]);

  const liveKey = JSON.stringify(live);
  useEffect(() => {
    if (!key) return;
    const tables = JSON.parse(liveKey) as LiveTable[];
    if (tables.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void fetchNow(), 400);
    };
    let channel = supabase.channel(`live:${key}:${Math.random().toString(36).slice(2)}`);
    for (const t of tables) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: t.table, ...(t.filter ? { filter: t.filter } : {}) },
        bump,
      );
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [key, liveKey, fetchNow]);

  const current = loaded && loaded.key === key ? loaded : null;

  const setData = useCallback(
    (next: T) => {
      if (key) setLoaded({ key, data: next, error: null });
    },
    [key],
  );

  return {
    data: current?.data,
    error: current?.error ?? null,
    loading: Boolean(key) && !current,
    refreshing,
    reload,
    setData,
  };
}
