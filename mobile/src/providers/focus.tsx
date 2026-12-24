import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

import { getActiveFocusSession, type FocusSession } from '@/api/focus';
import { computeFocusTimer, isShortSession } from '@/core/focus';
import { dismissAlarm, setAlarmGroup } from '@/lib/alarms';
import { cancelFocusWarning, scheduleFocusWarning } from '@/lib/notify';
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
 * The user's running focus session, kept current by sync, so one started, paused
 * or finished on the web shows up here too. Whenever its end moves, the alarm
 * that will ring at that moment moves with it.
 */
export function FocusProvider({ children }: { children: ReactNode }) {
  const userId = useUserId();
  const { data, error, loading, reload, setData } = useData(`focus:${userId}`, () => getActiveFocusSession(userId));
  const session = data ?? null;
  const known = data !== undefined;
  const ringingId = useRef<string | null>(null);

  const timingKey = session
    ? `${session.id}|${session.status}|${session.paused_at ?? ''}|${session.total_paused_seconds ?? 0}|${session.duration_minutes}`
    : 'none';

  useEffect(() => {
    if (!known) return;
    if (!session) {
      void cancelFocusWarning();
      void setAlarmGroup('focus', []);
      // Finished from the app or the web while it was ringing.
      if (ringingId.current) void dismissAlarm(ringingId.current);
      ringingId.current = null;
      return;
    }
    const { endsAtMs } = computeFocusTimer({
      now: Date.now(),
      startedAt: session.started_at,
      durationMinutes: session.duration_minutes,
      status: session.status,
      pausedAt: session.paused_at,
      totalPausedSeconds: session.total_paused_seconds,
    });
    const id = `focus-${session.id}`;
    ringingId.current = id;
    void scheduleFocusWarning(endsAtMs, session.task_title, session.duration_minutes);
    void setAlarmGroup(
      'focus',
      endsAtMs === null || endsAtMs <= Date.now()
        ? []
        : [
            {
              id,
              ...(isShortSession(session.duration_minutes)
                ? { title: 'Two minutes done', body: 'You showed up. Keep going, or stop here.' }
                : { title: 'Focus block finished', body: `${session.task_title}: log your progress.` }),
              url: 'sprintroom://focus',
              vibrate: true,
              snoozeMinutes: 5,
              at: endsAtMs,
            },
          ],
    );
    // timingKey captures every field that moves the end time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timingKey, known]);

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
