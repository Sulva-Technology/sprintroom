import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AlarmHelp } from '@/components/alarm-help';
import { Button, Card, Chip, ChipRow, Field, ProgressBar, Screen, SectionHeader, Title } from '@/components/ui';
import {
  addMinute,
  describeDuration,
  formatClock,
  formatCountdown,
  MAX_TIMER_MS,
  pauseTimer,
  resumeTimer,
  startTimer,
  timerLeft,
  type Timer,
} from '@/core/alarms';
import { dismissAlarm, ensureAlarmAccess } from '@/lib/alarms';
import { saveTimer, useClock } from '@/lib/clock';
import { space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/use-now';
import { newId } from '@/offline';
import { useUserId } from '@/providers/auth';

const PRESETS = [1, 3, 5, 10, 15, 30, 60];

function TimerCard({ timer, now }: { timer: Timer; now: number }) {
  const c = useColors();
  const userId = useUserId();
  const left = timerLeft(timer, now);
  const paused = timer.endsAt === null;
  const finished = left === 0;
  const alarmId = `timer-${timer.id}`;

  const save = (next: Timer | null) => void saveTimer(userId, timer.id, next);
  /** Anything done to a finished timer also stops it ringing. */
  const answer = (next: Timer | null) => {
    save(next);
    void dismissAlarm(alarmId);
  };

  return (
    <Card style={{ marginBottom: space.md, gap: space.sm }}>
      <Text style={{ color: c.textMuted, fontWeight: '600' }}>{timer.label || `${describeDuration(timer.durationMs)} timer`}</Text>
      <Text style={[styles.count, { color: finished ? c.danger : paused ? c.textMuted : c.text }]} accessibilityRole="timer">
        {formatCountdown(left)}
      </Text>
      <ProgressBar percent={Math.min(100, Math.round((1 - left / timer.durationMs) * 100))} />
      <Text style={{ color: c.textMuted }}>
        {finished ? "Time's up" : paused ? 'Paused' : `Rings at ${formatClock(timer.endsAt as number)}`}
      </Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {finished ? (
          <Button label="Again" onPress={() => answer(startTimer(timer.id, timer.label, timer.durationMs, Date.now()))} style={styles.flex} />
        ) : paused ? (
          <Button label="Resume" onPress={() => save(resumeTimer(timer, Date.now()))} style={styles.flex} />
        ) : (
          <Button label="Pause" onPress={() => save(pauseTimer(timer, Date.now()))} style={styles.flex} />
        )}
        <Button label="+1 min" variant="secondary" onPress={() => answer(addMinute(timer, Date.now()))} style={styles.flex} />
        <Button label={finished ? 'Done' : 'Delete'} variant="secondary" onPress={() => answer(null)} style={styles.flex} />
      </View>
    </Card>
  );
}

const digits = (text: string) => text.replace(/\D/g, '');

export function TimersPanel({ header }: { header: ReactNode }) {
  const userId = useUserId();
  const { timers } = useClock();
  const now = useNow(250);
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const [seconds, setSeconds] = useState('');
  const [label, setLabel] = useState('');
  const typed = Math.min(MAX_TIMER_MS, ((Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000);

  const start = async (durationMs: number) => {
    // Save first: the countdown must not wait for a permission prompt.
    const id = newId();
    const saved = saveTimer(userId, id, startTimer(id, label.trim(), durationMs, Date.now()));
    setHours('');
    setMinutes('');
    setSeconds('');
    setLabel('');
    await saved;
    await ensureAlarmAccess();
  };

  return (
    <Screen>
      {header}
      <Title subtitle="Run as many as you like. Close the app, they still ring.">Timers</Title>
      <AlarmHelp />
      {now ? timers.map((t) => <TimerCard key={t.id} timer={t} now={now} />) : null}

      <SectionHeader>New timer</SectionHeader>
      <Field label="Name (optional)" value={label} onChangeText={setLabel} maxLength={60} placeholder="Tea" />
      <ChipRow>
        {PRESETS.map((m) => (
          <Chip key={m} label={m === 60 ? '1 h' : `${m} min`} onPress={() => void start(m * 60_000)} />
        ))}
      </ChipRow>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        <View style={styles.flex}>
          <Field label="Hours" value={hours} onChangeText={(t) => setHours(digits(t))} keyboardType="number-pad" maxLength={2} placeholder="0" />
        </View>
        <View style={styles.flex}>
          <Field label="Minutes" value={minutes} onChangeText={(t) => setMinutes(digits(t))} keyboardType="number-pad" maxLength={3} placeholder="0" />
        </View>
        <View style={styles.flex}>
          <Field label="Seconds" value={seconds} onChangeText={(t) => setSeconds(digits(t))} keyboardType="number-pad" maxLength={2} placeholder="0" />
        </View>
      </View>
      <Button label={typed ? `Start ${describeDuration(typed)}` : 'Start'} onPress={() => void start(typed)} disabled={typed === 0} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  count: { fontSize: 52, fontWeight: '200', fontVariant: ['tabular-nums'], letterSpacing: -1 },
});
