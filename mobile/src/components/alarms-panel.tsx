import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { AlarmHelp } from '@/components/alarm-help';
import { Body, Button, Empty, Screen, Title } from '@/components/ui';
import { describeDays, describeWait, formatAlarmTime, nextRing, switchOn, type Alarm } from '@/core/alarms';
import { dismissAlarm, ensureAlarmAccess, setAlarmGroup, useAlarmProblems } from '@/lib/alarms';
import { saveAlarm, useClock } from '@/lib/clock';
import { radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/use-now';
import { useUserId } from '@/providers/auth';

function AlarmRow({ alarm, now }: { alarm: Alarm; now: number }) {
  const c = useColors();
  const userId = useUserId();
  const rings = nextRing(alarm, now);
  const on = rings !== null;
  const color = on ? c.text : c.textMuted;

  const toggle = async (next: boolean) => {
    if (next) await ensureAlarmAccess();
    await saveAlarm(userId, next ? switchOn(alarm, Date.now()) : { ...alarm, enabled: false });
    if (!next) await dismissAlarm(`alarm-${alarm.id}`);
  };

  return (
    <View style={[styles.row, { backgroundColor: c.card, borderColor: c.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${alarm.label || 'alarm'}, ${formatAlarmTime(alarm.time)}`}
        onPress={() => router.push({ pathname: '/alarm/edit', params: { id: alarm.id } })}
        style={{ flex: 1 }}>
        <Text style={[styles.time, { color }]}>{formatAlarmTime(alarm.time)}</Text>
        <Text style={{ color: c.textMuted }}>
          {[alarm.label, describeDays(alarm, now), rings ? describeWait(rings, now) : 'Off'].filter(Boolean).join(' · ')}
        </Text>
      </Pressable>
      <Switch value={on} onValueChange={(next) => void toggle(next)} accessibilityLabel={`${alarm.label || 'Alarm'} at ${formatAlarmTime(alarm.time)}`} />
    </View>
  );
}

export function AlarmsPanel({ header }: { header: ReactNode }) {
  const { alarms } = useClock();
  const now = useNow(15_000);
  const { problems } = useAlarmProblems();
  const [testing, setTesting] = useState(false);

  const test = async () => {
    setTesting(true);
    await ensureAlarmAccess();
    await setAlarmGroup('test', [
      {
        id: 'test',
        title: 'Test alarm',
        body: 'This is how SprintRoom rings.',
        url: 'sprintroom://focus?view=alarms',
        vibrate: true,
        snoozeMinutes: 1,
        at: Date.now() + 10_000,
      },
    ]);
    setTimeout(() => setTesting(false), 10_000);
  };

  return (
    <Screen>
      {header}
      <Title subtitle={problems.length ? undefined : 'Rings with the app closed, on silent, with no signal.'}>Alarms</Title>
      <AlarmHelp />
      <Button label="New alarm" onPress={() => router.push('/alarm/edit')} style={{ marginBottom: space.lg }} />
      {now && alarms.length === 0 ? <Empty title="No alarms yet" body="Set one for waking up, a meeting or a task." /> : null}
      {now ? alarms.map((a) => <AlarmRow key={a.id} alarm={a} now={now} />) : null}
      <Button label={testing ? 'Lock your phone now' : 'Test alarm in 10 seconds'} variant="ghost" onPress={test} disabled={testing} />
      {testing ? <Body muted style={{ textAlign: 'center' }}>It should light up the screen and ring until you stop it.</Body> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
  },
  time: { fontSize: 36, fontWeight: '300', fontVariant: ['tabular-nums'] },
});
