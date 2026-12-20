import { createContext, useContext, useEffect, type ReactNode } from 'react';

import { getActiveFocusSession, type FocusSession } from '@/api/focus';
import { computeFocusTimer } from '@/core/focus';
import { cancelFocusAlarms, scheduleFocusAlarms } from '@/lib/notify';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';

type FocusState = {
  session: FocusSession | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  setSession: (s: FocusSession | null) => void;
};

const FocusContext = createContext<FocusState | null>(null);

/**
 * The user's running focus session, kept live with Realtime so a session
 * started, paused or finished on the web shows up here too. Whenever its
 * timing changes, the OS alarms are re-scheduled to match.
 */
export function FocusProvider({ children }: { children: ReactNode }) {
  const userId = useUserId();
  const { data, error, loading, reload, setData } = useData(
    `focus:${userId}`,
    () => getActiveFocusSession(userId),
    [{ table: 'focus_sessions', filter: `user_id=eq.${userId}` }],
  );
  const session = data ?? null;

  const timingKey = session
    ? `${session.id}|${session.status}|${session.paused_at ?? ''}|${session.total_paused_seconds ?? 0}|${session.duration_minutes}`
    : 'none';

  useEffect(() => {
    if (!session) {
      void cancelFocusAlarms();
      return;
    }
    const timer = computeFocusTimer({
      now: Date.now(),
      startedAt: session.started_at,
      durationMinutes: session.duration_minutes,
      status: session.status,
      pausedAt: session.paused_at,
      totalPausedSeconds: session.total_paused_seconds,
    });
    void scheduleFocusAlarms(timer.endsAtMs, session.task_title);
    // timingKey captures every field that moves the end time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timingKey]);

  return (
    <FocusContext.Provider
      value={{ session, loading, error, reload, setSession: (s) => setData(s) }}>
      {children}
    </FocusContext.Provider>
  );
}

export function useFocusSession(): FocusState {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocusSession must be used inside FocusProvider');
  return ctx;
}
