import * as Haptics from 'expo-haptics';
import { useState } from 'react';

import type { Result } from '@/api/tasks';

/** Runs one write at a time and keeps its name (for a spinner) and error (for a banner). */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(name: string, fn: () => Promise<Result<T>>): Promise<Result<T>> {
    setBusy(name);
    setError(null);
    let res: Result<T>;
    try {
      res = await fn();
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : 'Something went wrong' };
    }
    setBusy(null);
    if (res.ok) void Haptics.selectionAsync();
    else setError(res.error);
    return res;
  }

  return { busy, error, setError, run };
}
