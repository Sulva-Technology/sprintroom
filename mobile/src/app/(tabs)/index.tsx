import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';

import { listHabits } from '@/api/rhythms';
import { listWorkspaceTasks, quickAddTask, type TaskWithProject } from '@/api/tasks';
import { FriendsStrip } from '@/components/friends';
import { FirstHabit, HabitsToday } from '@/components/habits';
import { Quote } from '@/components/quote';
import { TaskRow } from '@/components/task-row';
import { Chip, ChipRow, Empty, ErrorBanner, Loading, Screen, SectionHeader, Title } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { dayMoment } from '@/core/habits';
import { dateKeyInTimeZone, deviceTimeZone, groupMyDay } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { readTour, saveTour } from '@/lib/tour';
import { useData } from '@/lib/use-data';
import { glass, radius, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

type View_ = 'mine' | 'all' | 'blocked';

function greeting(name: string | null | undefined) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function MyDay() {
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspaceId, activeWorkspace, profile } = useWorkspace();
  const workspaceId = activeWorkspaceId as string;
  const [view, setView] = useState<View_>('mine');
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const { data, error, loading, refreshing, reload } = useData(
    `tasks:${workspaceId}`,
    () => listWorkspaceTasks(workspaceId)
  );

  // Habits are personal and follow the phone's own day, like their reminders.
  const habitDay = dateKeyInTimeZone(new Date(), deviceTimeZone());
  const { data: rhythms } = useData(`habits:${userId}:${habitDay}`, () => listHabits(userId, habitDay));
  const habits = useMemo(() => (rhythms ?? []).flatMap((r) => r.habits), [rhythms]);

  // Once per person, and only when they are looking: an alarm may have opened another screen.
  useFocusEffect(
    useCallback(() => {
      if (readTour(userId) !== null) return;
      saveTour(userId, 0);
      router.push('/tour');
    }, [userId]),
  );

  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone);
  const tasks = useMemo(() => data ?? [], [data]);
  const projects = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tasks) if (t.project_name) seen.set(t.project_id, t.project_name);
    return Array.from(seen, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks]);

  const filtered = projectFilter ? tasks.filter((t) => t.project_id === projectFilter) : tasks;
  const groups = groupMyDay(filtered, userId, todayKey);
  const editable = canEdit(activeWorkspace?.role);

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setAdding(true);
    setAddError(null);
    const res = await quickAddTask(title, workspaceId, userId, profile?.timezone ?? null);
    setAdding(false);
    if (!res.ok) {
      setAddError(res.error);
      return;
    }
    setDraft('');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void reload();
  };

  const section = (label: string, items: TaskWithProject[]) =>
    items.length === 0 ? null : (
      <View key={label}>
        <SectionHeader>{`${label} · ${items.length}`}</SectionHeader>
        {items.map((t) => (
          <TaskRow key={t.id} task={t} todayKey={todayKey} />
        ))}
      </View>
    );

  const openAll = filtered.filter((t) => t.status !== 'done');
  const blocked = filtered.filter((t) => t.status === 'blocked');

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <Title subtitle={activeWorkspace?.name}>{greeting(profile?.full_name)}</Title>

      {rhythms ? <Quote moment={dayMoment(habits)} /> : null}

      {editable ? (
        <View style={[styles.addRow, glass(c)]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Add a task for today"
            placeholderTextColor={c.textMuted}
            onSubmitEditing={add}
            returnKeyType="done"
            editable={!adding}
            maxLength={200}
            accessibilityLabel="Quick add a task for today"
            style={[styles.addInput, { color: c.text }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More task options"
            onPress={() => router.push('/task/new')}
            hitSlop={8}
            style={styles.addMore}>
            <Text style={{ color: c.primary, fontWeight: '600' }}>Details</Text>
          </Pressable>
        </View>
      ) : null}
      <ErrorBanner message={addError} />

      <ChipRow>
        <Chip label="Mine" selected={view === 'mine'} onPress={() => setView('mine')} />
        <Chip label="All open" selected={view === 'all'} onPress={() => setView('all')} />
        <Chip label={`Blocked${blocked.length ? ` · ${blocked.length}` : ''}`} selected={view === 'blocked'} onPress={() => setView('blocked')} />
      </ChipRow>
      {projects.length > 1 ? (
        <ChipRow>
          <Chip label="All projects" selected={!projectFilter} onPress={() => setProjectFilter(null)} />
          {projects.map((p) => (
            <Chip key={p.id} label={p.name} selected={projectFilter === p.id} onPress={() => setProjectFilter(p.id)} />
          ))}
        </ChipRow>
      ) : null}

      {rhythms && view === 'mine' ? (
        habits.length === 0 ? (
          <View style={{ marginTop: space.md }}>
            <FirstHabit />
          </View>
        ) : (
          <HabitsToday habits={habits} todayKey={habitDay} link />
        )
      ) : null}

      {view === 'mine' ? <FriendsStrip /> : null}

      <ErrorBanner message={error} />
      {loading && !data ? <Loading /> : null}

      {!loading && view === 'mine' ? (
        groups.overdue.length + groups.today.length + groups.upNext.length === 0 ? (
          <Empty title="Nothing on your plate" body="Add a task above, or pick one up from All open." />
        ) : (
          <>
            {section('Overdue', groups.overdue)}
            {section('Today', groups.today)}
            {section('Up next', groups.upNext)}
          </>
        )
      ) : null}

      {!loading && view === 'all' ? (
        openAll.length === 0 ? <Empty title="No open tasks" /> : section('Open', openAll)
      ) : null}

      {!loading && view === 'blocked' ? (
        blocked.length === 0 ? <Empty title="No blockers" body="Nobody is stuck right now." /> : section('Blocked', blocked)
      ) : null}
    </Screen>
  );
}

export default function MyDayScreen() {
  return (
    <WorkspaceGate>
      <MyDay />
    </WorkspaceGate>
  );
}

const styles = StyleSheet.create({
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    paddingLeft: space.lg,
    marginBottom: space.md,
  },
  addInput: { flex: 1, fontSize: 16, paddingVertical: space.md },
  addMore: { paddingHorizontal: space.lg, paddingVertical: space.md },
});
