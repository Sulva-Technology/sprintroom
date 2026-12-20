import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { loadTeamData } from '@/api/team';
import { Card, Empty, ErrorBanner, Loading, Screen, SectionHeader, Title } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { computeTeamPulse, describeActivity, initials, timeAgo } from '@/core/pulse';
import { useData } from '@/lib/use-data';
import { useNow } from '@/lib/use-now';
import { radius, space, useColors, type Palette } from '@/lib/theme';
import { useWorkspace } from '@/providers/workspace';

function Stat({ label, value, tone, c }: { label: string; value: number; tone?: string; c: Palette }) {
  return (
    <View style={[styles.stat, { backgroundColor: c.card, borderColor: c.border }]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[styles.statValue, { color: tone ?? c.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: c.textMuted }]}>{label}</Text>
    </View>
  );
}

function Avatar({ name, c }: { name: string; c: Palette }) {
  return (
    <View style={[styles.avatar, { backgroundColor: c.primarySoft }]}>
      <Text style={{ color: c.primary, fontWeight: '700', fontSize: 13 }}>{initials(name)}</Text>
    </View>
  );
}

function Team() {
  const c = useColors();
  const { activeWorkspaceId, activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspaceId as string;

  const { data, error, loading, refreshing, reload } = useData(`team:${workspaceId}`, () => loadTeamData(workspaceId), [
    { table: 'tasks', filter: `workspace_id=eq.${workspaceId}` },
    { table: 'focus_sessions', filter: `workspace_id=eq.${workspaceId}` },
    { table: 'task_activity', filter: `workspace_id=eq.${workspaceId}` },
  ]);

  const names = useMemo(() => new Map((data?.members ?? []).map((m) => [m.id, m.name])), [data]);
  const taskTitles = useMemo(() => new Map((data?.tasks ?? []).map((t) => [t.id, t.title])), [data]);
  const now = useNow(60_000);
  const pulse = data && now ? computeTeamPulse(data.tasks, data.sessions, new Date(now)) : null;
  const openTask = (id: string) => router.push({ pathname: '/task/[id]', params: { id } });

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <Title subtitle={activeWorkspace?.name}>Team pulse</Title>
      <ErrorBanner message={error} />
      {loading && !data ? <Loading /> : null}

      {pulse && data ? (
        <>
          <View style={styles.stats}>
            <Stat label="Focusing now" value={pulse.activeNow.length} tone={c.primary} c={c} />
            <Stat label="Sessions today" value={pulse.focusSessionsToday} c={c} />
            <Stat label="Blocked" value={pulse.blocked.length} tone={pulse.blocked.length ? c.danger : undefined} c={c} />
            <Stat label="Overdue" value={pulse.overdueCount} tone={pulse.overdueCount ? c.warning : undefined} c={c} />
          </View>

          <SectionHeader>Focusing now</SectionHeader>
          {pulse.activeNow.length === 0 ? (
            <Card>
              <Text style={{ color: c.textMuted }}>Nobody is in a focus session right now.</Text>
            </Card>
          ) : (
            pulse.activeNow.map((s) => {
              const name = names.get(s.user_id) ?? 'Teammate';
              return (
                <View key={s.id} style={[styles.person, { backgroundColor: c.card, borderColor: c.border }]}>
                  <Avatar name={name} c={c} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '600' }}>{name}</Text>
                    <Text style={{ color: c.textMuted }} numberOfLines={1}>
                      {s.task_id ? taskTitles.get(s.task_id) ?? 'A task' : 'Instant focus'} · since {timeAgo(s.started_at, now)}
                    </Text>
                  </View>
                </View>
              );
            })
          )}

          <SectionHeader>Blockers</SectionHeader>
          {pulse.blocked.length === 0 ? (
            <Card>
              <Text style={{ color: c.textMuted }}>No blockers. The path is clear.</Text>
            </Card>
          ) : (
            pulse.blocked.map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                onPress={() => openTask(t.id)}
                style={({ pressed }) => [styles.blocker, { backgroundColor: c.dangerSoft, opacity: pressed ? 0.85 : 1 }]}>
                <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>
                  {t.title}
                </Text>
                {t.blocked_reason ? <Text style={{ color: c.danger }}>{t.blocked_reason}</Text> : null}
                <Text style={{ color: c.textMuted, fontSize: 13 }}>{t.owner_id ? names.get(t.owner_id) ?? 'Teammate' : 'Unassigned'}</Text>
              </Pressable>
            ))
          )}

          {pulse.silent.length > 0 ? (
            <>
              <SectionHeader>Quiet for 24h+</SectionHeader>
              {pulse.silent.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  onPress={() => openTask(t.id)}
                  style={({ pressed }) => [styles.person, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={1}>
                      {t.title}
                    </Text>
                    <Text style={{ color: c.textMuted }}>
                      {t.owner_id ? names.get(t.owner_id) ?? 'Teammate' : 'Unassigned'} · updated {t.updated_at ? timeAgo(t.updated_at, now) : 'a while ago'}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </>
          ) : null}

          <SectionHeader>Recent activity</SectionHeader>
          {data.activity.length === 0 ? (
            <Empty title="No activity yet" />
          ) : (
            data.activity.map((a) => (
              <View key={a.id} style={styles.activity}>
                <Avatar name={a.user_id ? names.get(a.user_id) ?? '?' : '?'} c={c} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text }}>
                    <Text style={{ fontWeight: '600' }}>{a.user_id ? names.get(a.user_id) ?? 'Someone' : 'Someone'}</Text>{' '}
                    {describeActivity(a.type)} {a.task_title ? <Text style={{ fontWeight: '600' }}>{a.task_title}</Text> : null}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>{timeAgo(a.created_at, now)}</Text>
                </View>
              </View>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}

export default function TeamScreen() {
  return (
    <WorkspaceGate>
      <Team />
    </WorkspaceGate>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: {
    flexBasis: '47%',
    flexGrow: 1,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statValue: { fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 13, marginTop: 2 },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
  },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  blocker: { padding: space.md, borderRadius: radius.md, marginBottom: space.sm, gap: 4 },
  activity: { flexDirection: 'row', gap: space.md, marginBottom: space.md, alignItems: 'flex-start' },
});
