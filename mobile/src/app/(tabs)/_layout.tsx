import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { countUnread } from '@/api/inbox';
import { listRhythms } from '@/api/rhythms';
import { refreshAlarms } from '@/lib/alarms';
import { armClock, armRhythms } from '@/lib/clock';
import { useColors } from '@/lib/theme';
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
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspaceId } = useWorkspace();
  useArmedAlarms(userId);
  const { data: unread = 0 } = useData(activeWorkspaceId ? `unread:${activeWorkspaceId}` : null, () =>
    countUnread(activeWorkspaceId as string),
  );

  return (
    <FocusProvider>
    <NativeTabs tintColor={c.primary}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>My Day</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'checklist', selected: 'checklist' }} md="checklist" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="projects">
        <NativeTabs.Trigger.Label>Projects</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'folder', selected: 'folder.fill' }} md="folder" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="focus">
        <NativeTabs.Trigger.Label>Focus</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'timer', selected: 'timer' }} md="timer" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="inbox">
        <NativeTabs.Trigger.Label>Inbox</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'tray', selected: 'tray.fill' }} md="inbox" />
        {unread > 0 ? <NativeTabs.Trigger.Badge>{unread > 99 ? '99+' : String(unread)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'ellipsis.circle', selected: 'ellipsis.circle.fill' }} md="more_horiz" />
      </NativeTabs.Trigger>
    </NativeTabs>
    </FocusProvider>
  );
}
