import { createClient } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';

import { isSignedOut, readStoredUser } from '../auth';

afterEach(() => vi.useRealTimers());

it('keeps you signed in when an expired login cannot be refreshed for lack of signal', async () => {
  vi.useFakeTimers();
  const user = { id: 'u1', email: 'a@b.co' };
  const store = new Map([
    ['auth', JSON.stringify({ access_token: 'old', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 1, user })],
  ]);
  const events: { event: string; hasSession: boolean }[] = [];
  // The real library, on a phone whose every request fails.
  const { auth } = createClient('http://localhost', 'key', {
    auth: {
      storageKey: 'auth',
      storage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => void store.set(k, v),
        removeItem: (k) => void store.delete(k),
      },
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: () => Promise.reject(new TypeError('Network request failed')) },
  });
  auth.onAuthStateChange((event, session) => void events.push({ event, hasSession: Boolean(session) }));
  await vi.advanceTimersByTimeAsync(120_000);

  // What sent people to the sign-in screen before: the library says there is no session.
  expect(events.at(-1)?.hasSession).toBe(false);
  const stored = readStoredUser(store.get('auth') ?? null);
  expect(stored).toEqual(user);
  expect(events.some((e) => isSignedOut(e.event, e.hasSession, stored))).toBe(false);
});

it('still ends the session on a real sign-out or a wiped login', () => {
  expect(isSignedOut('SIGNED_OUT', false, { id: 'u1', email: null })).toBe(true);
  expect(isSignedOut('INITIAL_SESSION', false, readStoredUser(null))).toBe(true);
  expect(isSignedOut('TOKEN_REFRESHED', true, { id: 'u1', email: null })).toBe(false);
  expect(readStoredUser('not json')).toBeNull();
});
