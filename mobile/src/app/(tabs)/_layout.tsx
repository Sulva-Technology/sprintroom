import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect, useState } from 'react';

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

export default function TabsLayout() {
  const c = useColors();
  const { userId } = useAuth();
  const { activeWorkspaceId } = useWorkspace();
  const unread = useUnreadCount(userId, activeWorkspaceId);

  return (
    <FocusProvider>
    <NativeTabs tintColor={c.primary}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>My Day</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'checklist', selected: 'checklist' }} md="checklist" />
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
      <NativeTabs.Trigger name="team">
        <NativeTabs.Trigger.Label>Team</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.3', selected: 'person.3.fill' }} md="groups" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>You</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person.crop.circle', selected: 'person.crop.circle.fill' }} md="account_circle" />
      </NativeTabs.Trigger>
    </NativeTabs>
    </FocusProvider>
  );
}
