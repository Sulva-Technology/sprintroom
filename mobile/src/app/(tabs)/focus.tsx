import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import {
  cancelFocusSession,
  completeFocusSession,
  incrementDistraction,
  pauseFocusSession,
  resumeFocusSession,
  startFocusSession,
} from '@/api/focus';
import { listWorkspaceTasks } from '@/api/tasks';
import { Body, Button, Card, Chip, ChipRow, Empty, ErrorBanner, Field, Loading, Screen, SectionHeader, Title } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { computeFocusTimer, FOCUS_DURATIONS } from '@/core/focus';
import { isMyTask } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { useData } from '@/lib/use-data';
import { useNow } from '@/lib/use-now';
import { radius, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useFocusSession } from '@/providers/focus';
import { useWorkspace } from '@/providers/workspace';

function ProgressBar({ progress }: { progress: number }) {
  const c = useColors();
  return (
    <View
      style={[styles.track, { backgroundColor: c.chip }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
      <View style={[styles.fill, { backgroundColor: c.primary, width: `${Math.min(100, progress * 100)}%` }]} />
    </View>
  );
}

function RunningSession() {
  const c = useColors();
  const { session, setSession, reload } = useFocusSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [meaningful, setMeaningful] = useState(true);
  const [finishing, setFinishing] = useState(false);

  const s = session!;
  // Tick even while paused: a 0 clock would render '--:--' instead of the frozen time.
  const now = useNow(1000);
  const timer = computeFocusTimer({
    now,
    startedAt: s.started_at,
    durationMinutes: s.duration_minutes,
    status: s.status,
    pausedAt: s.paused_at,
    totalPausedSeconds: s.total_paused_seconds,
  });
  const showFinish = finishing || timer.isComplete;

  useEffect(() => {
    if (timer.isComplete) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [timer.isComplete]);

  const act = async (name: string, fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(name);
    setError(null);
    const res = await fn();
    setBusy(null);
    if (!res.ok) setError(res.error ?? 'Something went wrong');
    return res.ok;
  };

  const pause = () =>
    act('pause', async () => {
      const res = await pauseFocusSession(s);
      if (res.ok) setSession({ ...s, paused_at: res.data });
      return res;
    });

  const resume = () =>
    act('resume', async () => {
      const res = await resumeFocusSession(s);
      if (res.ok) setSession({ ...s, paused_at: null, total_paused_seconds: res.data });
      return res;
    });

  const distraction = () =>
    act('distraction', async () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const res = await incrementDistraction(s);
      if (res.ok) setSession({ ...s, distractions_count: res.data });
      return res;
    });

  const complete = () =>
    act('complete', async () => {
      const res = await completeFocusSession(s, note.trim(), meaningful);
      if (res.ok) {
        setSession(null);
        setNote('');
        setFinishing(false);
        void reload();
      }
      return res;
    });

  const cancel = () =>
    act('cancel', async () => {
      const res = await cancelFocusSession(s);
      if (res.ok) {
        setSession(null);
        void reload();
      }
      return res;
    });

  return (
    <Screen>
      <Title subtitle={s.project_name}>{s.task_title}</Title>
      <ErrorBanner message={error} />
      <Card style={styles.clockCard}>
        <Text
          style={[styles.clock, { color: timer.isPaused ? c.textMuted : c.text }]}
          accessibilityLabel={`${Math.floor(timer.remainingSeconds / 60)} minutes ${timer.remainingSeconds % 60} seconds left`}>
          {timer.formattedTime}
        </Text>
        <Body muted>{timer.isComplete ? 'Time is up' : timer.isPaused ? 'Paused' : 'Focusing'}</Body>
        <ProgressBar progress={timer.progress} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log a distraction"
          onPress={distraction}
          disabled={busy !== null}
          style={({ pressed }) => [styles.distraction, { backgroundColor: c.chip, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={{ color: c.text, fontWeight: '600' }}>Distracted · {s.distractions_count ?? 0}</Text>
        </Pressable>
      </Card>

      {showFinish ? (
        <Card style={{ marginTop: space.lg }}>
          <Field
            label="What did you get done?"
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="A line for your team's activity feed"
            maxLength={1000}
          />
          <View style={styles.switchRow}>
            <Body>This was meaningful progress</Body>
            <Switch value={meaningful} onValueChange={setMeaningful} accessibilityLabel="Meaningful progress" />
          </View>
          <Button label="Log session" onPress={complete} loading={busy === 'complete'} />
        </Card>
      ) : (
        <View style={styles.controls}>
          {timer.isPaused ? (
            <Button label="Resume" onPress={resume} loading={busy === 'resume'} style={styles.flex} />
          ) : (
            <Button label="Pause" variant="secondary" onPress={pause} loading={busy === 'pause'} style={styles.flex} />
          )}
          <Button label="Finish early" variant="secondary" onPress={() => setFinishing(true)} style={styles.flex} />
        </View>
      )}
      <Button label="Cancel session" variant="ghost" onPress={cancel} loading={busy === 'cancel'} style={{ marginTop: space.sm }} />
      <Body muted style={styles.hint}>
        Your phone will alert you one minute before the end and when time is up, even when locked.
      </Body>
    </Screen>
  );
}

function StartSession() {
  const c = useColors();
  const userId = useUserId();
  const params = useLocalSearchParams<{ taskId?: string }>();
  const { activeWorkspaceId, activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspaceId as string;
  const { setSession } = useFocusSession();
  const [duration, setDuration] = useState<number>(25);
  // undefined = nothing picked yet, so a task handed over from the task screen is preselected.
  const [picked, setTaskId] = useState<string | null | undefined>(undefined);
  const taskId = picked !== undefined ? picked : (params.taskId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data } = useData(`focus-tasks:${workspaceId}`, () => listWorkspaceTasks(workspaceId));
  const myTasks = useMemo(
    () =>
      (data ?? [])
        .filter((t) => t.status !== 'done' && (isMyTask(t, userId) || t.id === taskId))
        .slice(0, 30),
    [data, userId, taskId],
  );
  const editable = canEdit(activeWorkspace?.role);

  const start = async () => {
    setBusy(true);
    setError(null);
    const res = await startFocusSession({
      userId,
      workspaceId,
      role: activeWorkspace?.role,
      durationMinutes: duration,
      taskId,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (params.taskId) router.setParams({ taskId: undefined });
    setTaskId(undefined);
    setSession(res.data);
  };

  if (!editable) {
    return (
      <Screen>
        <Title>Focus</Title>
        <Empty title="View-only workspace" body="Viewers can't start focus sessions here. Ask an admin for member access." />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title subtitle="One task. No switching. Log what you did.">Focus</Title>
      <ErrorBanner message={error} />
      <SectionHeader>Length</SectionHeader>
      <ChipRow>
        {FOCUS_DURATIONS.map((d) => (
          <Chip key={d} label={`${d} min`} selected={duration === d} onPress={() => setDuration(d)} />
        ))}
      </ChipRow>

      <SectionHeader>Working on</SectionHeader>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected: taskId === null }}
        onPress={() => setTaskId(null)}
        style={[styles.option, { borderColor: taskId === null ? c.primary : c.border, backgroundColor: c.card }]}>
        <Text style={{ color: c.text, fontWeight: '600' }}>Instant focus</Text>
        <Text style={{ color: c.textMuted }}>No task, just protected time</Text>
      </Pressable>
      {myTasks.map((t) => (
        <Pressable
          key={t.id}
          accessibilityRole="radio"
          accessibilityState={{ selected: taskId === t.id }}
          onPress={() => setTaskId(t.id)}
          style={[styles.option, { borderColor: taskId === t.id ? c.primary : c.border, backgroundColor: c.card }]}>
          <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>
            {t.title}
          </Text>
          {t.project_name ? <Text style={{ color: c.textMuted }}>{t.project_name}</Text> : null}
        </Pressable>
      ))}

      <Button label={`Start ${duration}-minute session`} onPress={start} loading={busy} style={{ marginTop: space.lg }} />
    </Screen>
  );
}

function FocusScreenInner() {
  const { session, loading, error } = useFocusSession();
  if (loading && !session) {
    return (
      <Screen scroll={false}>
        <Loading />
        <ErrorBanner message={error} />
      </Screen>
    );
  }
  return session ? <RunningSession /> : <StartSession />;
}

export default function FocusScreen() {
  return (
    <WorkspaceGate>
      <FocusScreenInner />
    </WorkspaceGate>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clockCard: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
  clock: { fontSize: 72, fontWeight: '200', fontVariant: ['tabular-nums'], letterSpacing: -2 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden', alignSelf: 'stretch', marginTop: space.sm },
  fill: { height: '100%', borderRadius: radius.pill },
  distraction: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.pill, marginTop: space.sm },
  controls: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.lg },
  option: { borderWidth: 1.5, borderRadius: radius.md, padding: space.md, marginBottom: space.sm, gap: 2 },
  hint: { textAlign: 'center', marginTop: space.lg, fontSize: 13 },
});
