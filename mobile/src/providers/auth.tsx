import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { cancelFocusAlarms, syncRhythmReminders } from '@/lib/notify';
import { supabase } from '@/lib/supabase';

type AuthState = {
  session: Session | null;
  userId: string | null;
  isLoading: boolean;
};

const AuthContext = createContext<AuthState>({ session: null, userId: null, isLoading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setIsLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') {
        // The next person on this phone must not get this account's alarms.
        void cancelFocusAlarms();
        void syncRhythmReminders([]);
      }
      setSession(next);
      setIsLoading(false);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({ session, userId: session?.user.id ?? null, isLoading }),
    [session, isLoading],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

/** Signed-in user id. Only call inside screens behind the auth guard. */
export function useUserId(): string {
  const { userId } = useAuth();
  if (!userId) throw new Error('useUserId called outside the signed-in area');
  return userId;
}
