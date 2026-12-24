import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { readStoredUser } from '@/core/auth';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
// The same public key the web app ships as NEXT_PUBLIC_SUPABASE_ANON_KEY.
// It is safe in the client: Supabase RLS policies are what authorise every read and write.
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && key);
export const supabaseUrl = url ?? 'http://localhost:54321';
export const supabaseKey = key ?? 'missing-key';

const AUTH_STORAGE_KEY = 'sprintroom.auth';
const REQUEST_TIMEOUT_MS = 20_000;
const LOGIN_WAIT_MS = 5_000;

/** One bar of signal can leave a request hanging for minutes. Give up and let sync try again. */
const fetchWithTimeout: typeof fetch = async (input, init) => {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  init?.signal?.addEventListener('abort', abort);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener('abort', abort);
  }
};

/** Sign-in and file storage. For tables use `db`. */
export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storage: localStorage,
    storageKey: AUTH_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: { fetch: fetchWithTimeout },
});

/**
 * Tables, functions and Realtime. When the login can't be refreshed (no signal
 * for over an hour), the ordinary client quietly sends requests signed out, and
 * row-level security answers with empty lists. Syncing those would wipe the
 * phone's copy, so this client fails instead.
 */
export const db = createClient(supabaseUrl, supabaseKey, {
  accessToken: async () => {
    // Refreshing an expired login with no signal is retried for half a minute; don't keep anyone waiting.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), LOGIN_WAIT_MS);
    });
    const session = await Promise.race([supabase.auth.getSession().then(({ data }) => data.session), tooLong]);
    clearTimeout(timer);
    if (!session) throw new Error('Not signed in right now');
    return session.access_token;
  },
  global: { fetch: fetchWithTimeout },
});

/** Who is signed in according to this phone, without needing the network. */
export const storedUser = () => readStoredUser(localStorage.getItem(AUTH_STORAGE_KEY));

/** Forget the login on this phone, even with no signal to tell the server. */
export async function forgetSession() {
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

// Refresh the session only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
