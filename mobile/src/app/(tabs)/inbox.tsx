import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { listNotifications, markAllNotificationsRead, markNotificationRead, type InboxItem } from '@/api/inbox';
import { Button, Empty, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { notificationTitle, unreadCount } from '@/core/notifications';
import { timeAgo } from '@/core/pulse';
import { useData } from '@/lib/use-data';
import { useNow } from '@/lib/use-now';
import { radius, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

function Inbox() {
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspaceId } = useWorkspace();
  const workspaceId = activeWorkspaceId as string;
  const [error, setError] = useState<string | null>(null);

  const { data, error: loadError, loading, refreshing, reload, setData } = useData(
    `inbox:${userId}:${workspaceId}`,
    () => listNotifications(userId, workspaceId),
    [{ table: 'notifications', filter: `user_id=eq.${userId}` }],
  );
  const items = data ?? [];
  const unread = unreadCount(items);
  const now = useNow(60_000);

  const open = async (item: InboxItem) => {
    if (!item.read_at) {
      setData(items.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n)));
      const res = await markNotificationRead(item.id, userId);
      if (!res.ok) setError(res.error);
    }
    if (item.task_id) router.push({ pathname: '/task/[id]', params: { id: item.task_id } });
  };

  const readAll = async () => {
    const stamp = new Date().toISOString();
    setData(items.map((n) => (n.read_at ? n : { ...n, read_at: stamp })));
    const res = await markAllNotificationsRead(userId, workspaceId);
    if (!res.ok) {
      setError(res.error);
      void reload();
    }
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <Title subtitle={unread ? `${unread} unread` : 'All caught up'}>Inbox</Title>
      {unread > 0 ? <Button label="Mark all as read" variant="secondary" onPress={readAll} style={{ marginBottom: space.md }} /> : null}
      <ErrorBanner message={error ?? loadError} />
      {loading && !data ? <Loading /> : null}
      {!loading && items.length === 0 ? (
        <Empty title="No notifications" body="You'll hear about assignments, comments and blockers here." />
      ) : null}
      {items.map((n) => (
        <Pressable
          key={n.id}
          accessibilityRole="button"
          accessibilityLabel={`${n.read_at ? '' : 'Unread. '}${notificationTitle(n.type, n.actor_name)}. ${n.task_title ?? ''}`}
          onPress={() => void open(n)}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: n.read_at ? c.card : c.primarySoft, borderColor: c.border, opacity: pressed ? 0.85 : 1 },
          ]}>
          {!n.read_at ? <View style={[styles.dot, { backgroundColor: c.primary }]} /> : null}
          <View style={styles.main}>
            <Text style={[styles.title, { color: c.text }]}>{notificationTitle(n.type, n.actor_name)}</Text>
            {n.task_title ? (
              <Text style={{ color: c.text }} numberOfLines={1}>
                {n.task_title}
              </Text>
            ) : null}
            {n.body && n.body !== n.task_title ? (
              <Text style={{ color: c.textMuted }} numberOfLines={2}>
                {n.body}
              </Text>
            ) : null}
            <Text style={[styles.time, { color: c.textMuted }]}>{timeAgo(n.created_at, now)}</Text>
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}

export default function InboxScreen() {
  return (
    <WorkspaceGate>
      <Inbox />
    </WorkspaceGate>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
    alignItems: 'flex-start',
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  main: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600' },
  time: { fontSize: 12, marginTop: 4 },
});
