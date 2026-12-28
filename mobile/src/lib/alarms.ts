/**
 * Hands alarms to the operating system. Each feature owns a named group and
 * replaces it whole; everything else (ringing, snoozing, surviving a restart)
 * happens in modules/sprint-alarm with the app closed and no network.
 */
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { alarmProblems, fallbackNotifications, itemDue, type AlarmItem } from '@/core/alarms';
import { ensureNotificationPermission } from '@/lib/notify';

import SprintAlarm, { type AlarmAccess, type AlarmSetting } from '../../modules/sprint-alarm';

export type AlarmGroup = 'alarms' | 'timers' | 'focus' | 'rhythms' | 'test' | 'snooze';

const GROUPS_KEY = 'sprintroom.alarmGroups';
const FALLBACK_PREFIX = 'alarm|';
const FALLBACK_CATEGORY = 'alarm';
const FALLBACK_SNOOZE = 'snooze';

type Groups = Partial<Record<AlarmGroup, AlarmItem[]>>;

function readGroups(): Groups {
  try {
    return JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '{}') as Groups;
  } catch {
    return {};
  }
}

let queue: Promise<void> = Promise.resolve();

/** One at a time: two overlapping updates could undo each other. */
function apply(): Promise<void> {
  queue = queue.then(applyNow).catch((e: unknown) => console.warn('Could not set alarms', e));
  return queue;
}

async function applyNow() {
  if (!SprintAlarm) return;
  const groups = readGroups();
  const { engine, authorized } = SprintAlarm.access();
  const native = engine === 'clock' && authorized;
  if (native) {
    for (const [group, items] of Object.entries(groups)) {
      if (group !== 'snooze') await SprintAlarm.sync(group, JSON.stringify(items));
    }
  }
  if (Platform.OS === 'ios') await setFallback(native ? [] : Object.values(groups).flat());
}

async function setFallback(items: AlarmItem[]) {
  for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
    if (n.identifier.startsWith(FALLBACK_PREFIX)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  const wanted = fallbackNotifications(items, Date.now());
  if (wanted.length === 0 || !(await Notifications.getPermissionsAsync()).granted) return;
  await Notifications.setNotificationCategoryAsync(FALLBACK_CATEGORY, [
    { identifier: FALLBACK_SNOOZE, buttonTitle: 'Snooze', options: { opensAppToForeground: true } },
  ]);
  for (const { key, item, trigger } of wanted) {
    await Notifications.scheduleNotificationAsync({
      identifier: FALLBACK_PREFIX + key,
      content: {
        title: item.title,
        body: item.body,
        sound: `${item.sound ?? 'sprint_alarm'}.wav`,
        interruptionLevel: 'timeSensitive',
        categoryIdentifier: item.snoozeMinutes ? FALLBACK_CATEGORY : undefined,
        data: { url: item.url.replace('sprintroom:/', ''), alarm: item },
      },
      trigger:
        trigger.kind === 'date'
          ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: trigger.at }
          : {
              type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
              weekday: trigger.weekday,
              hour: trigger.hour,
              minute: trigger.minute,
            },
    });
  }
}

/** Make `group` exactly `items`. */
export function setAlarmGroup(group: AlarmGroup, items: AlarmItem[]): Promise<void> {
  const groups = readGroups();
  if (JSON.stringify(groups[group] ?? []) === JSON.stringify(items)) return queue;
  localStorage.setItem(GROUPS_KEY, JSON.stringify({ ...groups, [group]: items }));
  return apply();
}

/** Put every alarm back in step with the phone's clock and permissions. Call when the app opens. */
export const refreshAlarms = apply;

/** Silence an alarm that is ringing or snoozed. A repeating one still rings next time. */
export async function dismissAlarm(id: string) {
  await SprintAlarm?.dismiss(id);
  if (Platform.OS === 'ios') await setAlarmGroup('snooze', (readGroups().snooze ?? []).filter((i) => i.id !== id));
}

/** Notifications answered on an iPhone without AlarmKit. */
export function handleAlarmResponse(response: Notifications.NotificationResponse) {
  const item = response.notification.request.content.data?.alarm as AlarmItem | undefined;
  if (!item) return;
  if (response.actionIdentifier !== FALLBACK_SNOOZE) {
    void dismissAlarm(item.id);
    return;
  }
  const { weekly: _weekly, local: _local, ...rest } = item;
  const others = (readGroups().snooze ?? []).filter((i) => i.id !== item.id && itemDue(i, Date.now()) !== null);
  void setAlarmGroup('snooze', [...others, { ...rest, at: Date.now() + item.snoozeMinutes * 60_000 }]);
}

/** Sign-out: nothing of this account's may ring for whoever has the phone next. */
export async function clearAllAlarms() {
  const groups = readGroups();
  const items = Object.values(groups).flat();
  localStorage.setItem(GROUPS_KEY, JSON.stringify(Object.fromEntries(Object.keys(groups).map((g) => [g, []]))));
  await apply();
  for (const { id } of items) await SprintAlarm?.dismiss(id);
}

const readAccess = (): AlarmAccess | null => SprintAlarm?.access() ?? null;

/** Ask for whatever the phone needs to ring. Call from a tap, when the reason is obvious. */
export async function ensureAlarmAccess(): Promise<void> {
  if (!SprintAlarm) return;
  const access = readAccess();
  if (access?.engine === 'clock' && access.canAsk) await SprintAlarm.requestAccess();
  if (Platform.OS === 'android' || !readAccess()?.authorized) await ensureNotificationPermission();
  await apply();
}

export function openAlarmSetting(setting: AlarmSetting | 'app') {
  if (setting === 'app' || Platform.OS === 'ios') void Linking.openSettings();
  else SprintAlarm?.openSettings(setting);
}

/** What would stop alarms ringing properly, checked again whenever the app comes back. */
export function useAlarmProblems() {
  const [problems, setProblems] = useState(() => alarmProblems(readAccess()));
  const check = useCallback(() => setProblems(alarmProblems(readAccess())), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, [check]);
  return { problems, check };
}

export type AlarmActivity = {
  ringing: { id: string; title: string } | null;
  snoozed: { id: string; title: string; at: number }[];
};

/** What is ringing or snoozed right now, for the bar that can stop it from inside the app. */
export function useAlarmActivity(): AlarmActivity {
  const [activity, setActivity] = useState<AlarmActivity>({ ringing: null, snoozed: [] });
  useEffect(() => {
    if (!SprintAlarm) return;
    const alarm = SprintAlarm;
    const read = () => {
      void alarm.snoozed().then((snoozed) => setActivity({ ringing: alarm.ringing(), snoozed }));
    };
    read();
    const change = alarm.addListener('onChange', read);
    const state = AppState.addEventListener('change', (s) => {
      if (s === 'active') read();
    });
    return () => {
      change.remove();
      state.remove();
    };
  }, []);
  return activity;
}
