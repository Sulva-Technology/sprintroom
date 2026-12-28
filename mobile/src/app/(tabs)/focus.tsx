import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  cancelFocusSession,
  completeFocusSession,
  extendFocusSession,
  incrementDistraction,
  pauseFocusSession,
  resumeFocusSession,
  startFocusSession,
} from '@/api/focus';
import { listWorkspaceTasks } from '@/api/tasks';
import { AlarmsPanel } from '@/components/alarms-panel';
import { Quote } from '@/components/quote';
import { SoundPicker } from '@/components/sound-picker';
import { TimersPanel } from '@/components/timers-panel';
import { Body, Button, Card, Chip, ChipRow, Empty, ErrorBanner, Field, Loading, Screen, SectionHeader, Title, Toggle } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { computeFocusTimer, FOCUS_DURATIONS, isShortSession, KEEP_GOING_MINUTES, TWO_MINUTES } from '@/core/focus';
import { isMyTask } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { ensureAlarmAccess } from '@/lib/alarms';
import { startFocusSound } from '@/lib/focus-sound';
import { useData } from '@/lib/use-data';
import { useNow } from '@/lib/use-now';
import { glass, radius, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useFocusSession } from '@/providers/focus';
import { useWorkspace } from '@/providers/workspace';

function ProgressBar({ progress }: { progress: number }) {
  const c = useColors();
  return (
    <View
      style={[styles.track, { backgroundColor: c.inset }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
      <View style={[styles.fill, { backgroundColor: c.primary, width: `${Math.min(100, progress * 100)}%` }]} />
    </View>
  );
}

function RunningSession({ header }: { header: ReactNode }) {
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
  const isShort = isShortSession(s.duration_minutes);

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

  const keepGoing = () =>
    act('extend', async () => {
      const res = await extendFocusSession(s);
      if (res.ok) {
        setFinishing(false);
        setSession(res.data);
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
      {header}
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
          {isShort ? <Body style={{ fontWeight: '700', marginBottom: space.xs }}>You showed up. Starting was the hard part.</Body> : null}
          <Quote moment="win" />
          {isShort ? (
            <Button
              label={`Keep going to ${KEEP_GOING_MINUTES} minutes`}
              onPress={keepGoing}
              loading={busy === 'extend'}
              disabled={busy !== null}
              style={{ marginBottom: space.lg }}
            />
          ) : null}
          <Field
            label={isShort ? 'What did you get done? (optional)' : 'What did you get done?'}
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="A line for your team's activity feed"
            maxLength={1000}
          />
          <View style={styles.switchRow}>
            <Body>This was meaningful progress</Body>
            <Toggle value={meaningful} onValueChange={setMeaningful} accessibilityLabel="Meaningful progress" />
          </View>
          <Button label={isShort ? 'Stop here and log it' : 'Log session'} variant={isShort ? 'secondary' : 'primary'} onPress={complete} loading={busy === 'complete'} />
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
      {timer.isComplete ? null : <SoundPicker sessionId={s.id} />}
      <Button label="Cancel session" variant="ghost" onPress={cancel} loading={busy === 'cancel'} style={{ marginTop: space.sm }} />
      <Body muted style={styles.hint}>
        {isShort
          ? 'Just two minutes. Your phone rings when they are up, even locked and offline.'
          : 'Your phone gives you a nudge one minute before the end, then rings when time is up, even locked and offline.'}
      </Body>
    </Screen>
  );
}

function StartSession({ header }: { header: ReactNode }) {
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
  const [busy, setBusy] = useState<number | null>(null);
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

  const start = async (minutes: number) => {
    setBusy(minutes);
    setError(null);
    await ensureAlarmAccess();
    const res = await startFocusSession({
      userId,
      workspaceId,
      durationMinutes: minutes,
      taskId,
    });
    setBusy(null);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (params.taskId) router.setParams({ taskId: undefined });
    setTaskId(undefined);
    startFocusSound(res.data.id);
    setSession(res.data);
  };

  if (!editable) {
    return (
      <Screen>
        {header}
        <Title>Focus</Title>
        <Empty title="View-only workspace" body="Viewers can't start focus sessions here. Ask an admin for member access." />
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <Title subtitle="One task. No switching. Log what you did.">Focus</Title>
      <ErrorBanner message={error} />
      <Quote moment="start" />
      <Button
        label="Hard to begin? Just 2 minutes"
        variant="secondary"
        onPress={() => start(TWO_MINUTES)}
        loading={busy === TWO_MINUTES}
        disabled={busy !== null}
      />
      <SectionHeader>Length</SectionHeader>
      <ChipRow>
        {FOCUS_DURATIONS.map((d) => (
          <Chip key={d} label={`${d} min`} selected={duration === d} onPress={() => setDuration(d)} />
        ))}
      </ChipRow>

      <SoundPicker sessionId={null} />

      <SectionHeader>Working on</SectionHeader>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected: taskId === null }}
        onPress={() => setTaskId(null)}
        style={[styles.option, glass(c), taskId === null ? { borderColor: c.primary, backgroundColor: c.primarySoft } : null]}>
        <Text style={{ color: c.text, fontWeight: '600' }}>Instant focus</Text>
        <Text style={{ color: c.textMuted }}>No task, just protected time</Text>
      </Pressable>
      {myTasks.map((t) => (
        <Pressable
          key={t.id}
          accessibilityRole="radio"
          accessibilityState={{ selected: taskId === t.id }}
          onPress={() => setTaskId(t.id)}
          style={[styles.option, glass(c), taskId === t.id ? { borderColor: c.primary, backgroundColor: c.primarySoft } : null]}>
          <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>
            {t.title}
          </Text>
          {t.project_name ? <Text style={{ color: c.textMuted }}>{t.project_name}</Text> : null}
        </Pressable>
      ))}

      <Button label={`Start ${duration}-minute session`} onPress={() => start(duration)} loading={busy === duration} disabled={busy !== null} style={{ marginTop: space.lg }} />
    </Screen>
  );
}

function FocusSessionScreen({ header }: { header: ReactNode }) {
  const { session, loading, error } = useFocusSession();
  if (loading && !session) {
    return (
      <Screen scroll={false}>
        <Loading />
        <ErrorBanner message={error} />
      </Screen>
    );
  }
  return session ? <RunningSession header={header} /> : <StartSession header={header} />;
}

const VIEWS = [
  { id: 'focus', label: 'Focus' },
  { id: 'alarms', label: 'Alarms' },
  { id: 'timers', label: 'Timers' },
] as const;

export default function FocusScreen() {
  // Alarms, notifications and other screens open a view by link.
  const { view = 'focus' } = useLocalSearchParams<{ view?: string }>();
  const header = (
    <View style={{ marginBottom: space.md }}>
      <ChipRow>
        {VIEWS.map((v) => (
          <Chip key={v.id} label={v.label} selected={view === v.id} onPress={() => router.setParams({ view: v.id })} />
        ))}
      </ChipRow>
    </View>
  );
  // Alarms and timers belong to the phone, so they need no workspace.
  if (view === 'alarms') return <AlarmsPanel header={header} />;
  if (view === 'timers') return <TimersPanel header={header} />;
  return (
    <WorkspaceGate>
      <FocusSessionScreen header={header} />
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
  option: { borderRadius: radius.lg, padding: space.lg, marginBottom: space.sm, gap: 2 },
  hint: { textAlign: 'center', marginTop: space.lg, fontSize: 14 },
});
