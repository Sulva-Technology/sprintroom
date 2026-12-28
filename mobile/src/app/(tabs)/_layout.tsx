import { useEffect } from 'react';
import { AppState } from 'react-native';

import { countUnread } from '@/api/inbox';
import { listRhythms } from '@/api/rhythms';
import { AppTabs } from '@/components/app-tabs';
import { refreshAlarms } from '@/lib/alarms';
import { armClock, armRhythms } from '@/lib/clock';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { FocusProvider } from '@/providers/focus';
import { useWorkspace } from '@/providers/workspace';

/** Keeps this user's alarms, timers and habit reminders set, wherever they were last changed. */
function useArmedAlarms(userId: string) {
  const { data: rhythms } = useData(`rhythm-alarms:${userId}`, () => listRhythms(userId));
  useEffect(() => {
    if (rhythms) void armRhythms(rhythms);
  }, [rhythms]);
  useEffect(() => {
    void armClock(userId).then(refreshAlarms);
    // The clock, time zone or a permission may have changed while we were away.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshAlarms();
    });
    return () => sub.remove();
  }, [userId]);
}

export default function TabsLayout() {
  const userId = useUserId();
  const { activeWorkspaceId } = useWorkspace();
  useArmedAlarms(userId);
  const { data: unread = 0 } = useData(activeWorkspaceId ? `unread:${activeWorkspaceId}` : null, () =>
    countUnread(activeWorkspaceId as string),
  );

  return (
    <FocusProvider>
      <AppTabs unread={unread} />
    </FocusProvider>
  );
}
