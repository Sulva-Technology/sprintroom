import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { clearAllAlarms } from '@/lib/alarms';
import { isSignedOut, type StoredUser } from '@/core/auth';
import { forgetSession, storedUser, supabase } from '@/lib/supabase';
import { startOffline, stopOffline } from '@/offline';

type AuthState = {
  user: StoredUser | null;
  userId: string | null;
  /** Leave this phone clean: signs out, deletes the local copy and cancels the account's alarms. */
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

/** Opens the phone's copy before any screen renders with this user. */
function openStoredUser(): StoredUser | null {
  const user = storedUser();
  if (user) startOffline(user.id);
  return user;
}

/**
 * Who is signed in comes from the phone, not from the server: with no signal an
 * expired token can't be refreshed, and that must not look like a sign-out.
 * Only an actual sign-out, or the server revoking the login, ends the session.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<StoredUser | null>(openStoredUser);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session) {
        startOffline(session.user.id);
        setUser((current) =>
          current?.id === session.user.id ? current : { id: session.user.id, email: session.user.email ?? null },
        );
      } else if (isSignedOut(event, false, storedUser())) {
        // Unsent changes stay on disk and alarms stay set: a revoked login must
        // not cost anyone their work or their wake-up.
        setUser(null);
        stopOffline();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = useCallback(async () => {
    setUser(null);
    stopOffline({ erase: true });
    await clearAllAlarms();
    await forgetSession();
  }, []);

  const value = useMemo(() => ({ user, userId: user?.id ?? null, signOut }), [user, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Signed-in user id. Only call inside screens behind the auth guard. */
export function useUserId(): string {
  const { userId } = useAuth();
  if (!userId) throw new Error('useUserId called outside the signed-in area');
  return userId;
}
