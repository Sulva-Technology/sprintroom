import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { listRhythms } from '@/api/rhythms';
import { syncRhythmReminders } from '@/lib/notify';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { FocusProvider } from '@/providers/focus';
import { useWorkspace } from '@/providers/workspace';

/** Live unread count for the Inbox badge. */
function useUnreadCount(userId: string | null, workspaceId: string | undefined) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId || !workspaceId) return;
    const load = async () => {
      const { count: n } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('workspace_id', workspaceId)
        .is('read_at', null);
      setCount(n ?? 0);
    };
    void load();
    const channel = supabase
      .channel(`unread:${userId}:${workspaceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => {
        void load();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, workspaceId]);
  return count;
}

/** Re-arm rhythm reminders at launch and on return, to pick up edits made on another device. */
function useRhythmReminders(userId: string | null) {
  useEffect(() => {
    if (!userId) return;
    const sync = () =>
      void listRhythms(userId).then((res) => {
        if (res.ok) void syncRhythmReminders(res.data);
      });
    sync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => sub.remove();
  }, [userId]);
}

export default function TabsLayout() {
  const c = useColors();
  const { userId } = useAuth();
  const { activeWorkspaceId } = useWorkspace();
  useRhythmReminders(userId);
  const unread = useUnreadCount(userId, activeWorkspaceId);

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
