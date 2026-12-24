import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Switch, View } from 'react-native';

import { AlarmHelp } from '@/components/alarm-help';
import { MomentPicker } from '@/components/moment-picker';
import { Body, Button, Chip, ChipRow, ErrorBanner, Field, Screen, SectionHeader } from '@/components/ui';
import {
  describeDays,
  describeWait,
  formatAlarmTime,
  localDateKey,
  localTime,
  nextDateFor,
  nextRing,
  SNOOZE_CHOICES,
  toDate,
  type Alarm,
} from '@/core/alarms';
import { WEEK_ORDER, WEEKDAYS } from '@/core/rhythms';
import type { Task } from '@/core/tasks';
import { dismissAlarm, ensureAlarmAccess } from '@/lib/alarms';
import { deleteAlarm, readClock, saveAlarm } from '@/lib/clock';
import { space } from '@/lib/theme';
import { useNow } from '@/lib/use-now';
import { local, newId } from '@/offline';
import { useUserId } from '@/providers/auth';

function newAlarm(taskId: string | null): Alarm {
  const now = Date.now();
  const time = localTime(now + 60 * 60_000);
  return {
    id: newId(),
    label: local().get<Task>('tasks', taskId)?.title.slice(0, 100) ?? '',
    time,
    days: [],
    date: nextDateFor(time, now),
    enabled: true,
    snoozeMinutes: 9,
    vibrate: true,
    taskId,
  };
}

/** Creates an alarm (for `?taskId=` if given), or edits the one in `?id=`. */
export default function EditAlarm() {
  const { id, taskId } = useLocalSearchParams<{ id?: string; taskId?: string }>();
  const userId = useUserId();
  const [existing] = useState(() => readClock(userId).alarms.find((a) => a.id === id));
  const [alarm, setAlarm] = useState<Alarm>(() => ({ ...(existing ?? newAlarm(taskId ?? null)), enabled: true }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Until a day is picked, a one-time alarm means "next time the clock says this".
  const [pickedDay, setPickedDay] = useState(() => Boolean(existing && nextRing(existing, Date.now()) !== null));
  const now = useNow(15_000);
  const change = (patch: Partial<Alarm>) => setAlarm((a) => ({ ...a, ...patch }));

  const current: Alarm = pickedDay || !now ? alarm : { ...alarm, date: nextDateFor(alarm.time, now) };
  const rings = now ? nextRing(current, now) : null;

  const save = async () => {
    if (nextRing(current, Date.now()) === null) {
      setError('That moment has already passed. Pick a later time or day.');
      return;
    }
    setSaving(true);
    const id = `alarm-${current.id}`;
    // Saved before asking for permission, so nothing is lost if the answer is no.
    await saveAlarm(userId, { ...current, label: current.label.trim() });
    if (existing) await dismissAlarm(id);
    await ensureAlarmAccess();
    setSaving(false);
    router.back();
  };

  const remove = async () => {
    await deleteAlarm(userId, alarm.id);
    await dismissAlarm(`alarm-${alarm.id}`);
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: existing ? 'Edit alarm' : 'New alarm' }} />
      <Screen edges={[]}>
        <AlarmHelp />
        <MomentPicker
          mode="time"
          label="Time"
          value={toDate(current.date, current.time)}
          text={formatAlarmTime(current.time)}
          onChange={(next) => change({ time: localTime(next.getTime()) })}
        />
        <Body muted style={{ textAlign: 'center', marginTop: space.md }}>
          {rings ? `Rings ${describeWait(rings, now)}` : ' '}
        </Body>

        <SectionHeader>Repeat</SectionHeader>
        <ChipRow wrap>
          {WEEK_ORDER.map((d) => (
            <Chip
              key={d}
              label={WEEKDAYS[d]}
              selected={alarm.days.includes(d)}
              onPress={() => change({ days: alarm.days.includes(d) ? alarm.days.filter((x) => x !== d) : [...alarm.days, d] })}
            />
          ))}
        </ChipRow>

        {alarm.days.length === 0 ? (
          <>
            <SectionHeader>Once, on</SectionHeader>
            <MomentPicker
              mode="date"
              label="Day"
              value={toDate(current.date, current.time)}
              text={now ? describeDays(current, now) : ''}
              minimumDate={now ? toDate(localDateKey(now), '00:00') : undefined}
              onChange={(next) => {
                setPickedDay(true);
                change({ date: localDateKey(next.getTime()) });
              }}
            />
          </>
        ) : null}

        <View style={{ height: space.lg }} />
        <Field label="Label" value={alarm.label} onChangeText={(label) => change({ label })} maxLength={100} placeholder="Wake up" />

        <SectionHeader>Snooze</SectionHeader>
        <ChipRow wrap>
          {SNOOZE_CHOICES.map((m) => (
            <Chip key={m} label={m ? `${m} min` : 'Off'} selected={alarm.snoozeMinutes === m} onPress={() => change({ snoozeMinutes: m })} />
          ))}
        </ChipRow>

        {Platform.OS === 'android' ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.lg }}>
            <Body>Vibrate</Body>
            <Switch value={alarm.vibrate} onValueChange={(vibrate) => change({ vibrate })} accessibilityLabel="Vibrate" />
          </View>
        ) : null}

        <Button label="Save alarm" onPress={save} loading={saving} style={{ marginTop: space.xl, marginBottom: space.md }} />
        <ErrorBanner message={error} />
        {existing ? <Button label="Delete alarm" variant="danger" onPress={remove} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
