import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TaskWithProject } from '@/api/tasks';
import { describeDeadline, isTaskStatus, STATUS_LABELS } from '@/core/tasks';
import { priorityColor, radius, space, statusColor, useColors } from '@/lib/theme';

export function TaskRow({ task, todayKey }: { task: TaskWithProject; todayKey: string }) {
  const c = useColors();
  const status = statusColor(task.status, c);
  const due = describeDeadline(task.deadline, todayKey);
  const overdue = Boolean(task.deadline && task.status !== 'done' && task.deadline.slice(0, 10) < todayKey);
  const statusLabel = isTaskStatus(task.status) ? STATUS_LABELS[task.status] : task.status;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${statusLabel}${due ? `, ${due}` : ''}`}
      onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 },
      ]}>
      <View style={[styles.priority, { backgroundColor: priorityColor(task.priority, c) }]} />
      <View style={styles.main}>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
          {task.title}
        </Text>
        <View style={styles.meta}>
          <View style={[styles.badge, { backgroundColor: status.bg }]}>
            <Text style={[styles.badgeText, { color: status.fg }]}>{statusLabel}</Text>
          </View>
          {task.project_name ? (
            <Text style={[styles.metaText, { color: c.textMuted }]} numberOfLines={1}>
              {task.project_name}
            </Text>
          ) : null}
          {due ? <Text style={[styles.metaText, { color: overdue ? c.danger : c.textMuted }]}>{due}</Text> : null}
        </View>
        {task.status === 'blocked' && task.blocked_reason ? (
          <Text style={[styles.blocked, { color: c.danger }]} numberOfLines={2}>
            Blocked: {task.blocked_reason}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
    overflow: 'hidden',
  },
  priority: { width: 4 },
  main: { flex: 1, padding: space.md, gap: 6 },
  title: { fontSize: 16, fontWeight: '600' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  badgeText: { fontSize: 13, fontWeight: '600' },
  metaText: { fontSize: 14 },
  blocked: { fontSize: 14 },
});
