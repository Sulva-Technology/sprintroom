/**
 * The user's alarms and timers. They belong to this phone, not the workspace:
 * stored here, never uploaded, and re-armed with the system on every change.
 */
import { useSyncExternalStore } from 'react';

import { alarmItems, timerItems, type Alarm, type Timer } from '@/core/alarms';
import { rhythmReminders, type Rhythm } from '@/core/rhythms';
import { setAlarmGroup } from '@/lib/alarms';
import { useUserId } from '@/providers/auth';

export type Clock = { alarms: Alarm[]; timers: Timer[] };

const EMPTY: Clock = { alarms: [], timers: [] };
const keyFor = (userId: string) => `sprintroom.clock.${userId}`;

const cache = new Map<string, Clock>();
const listeners = new Set<() => void>();

export function readClock(userId: string): Clock {
  let clock = cache.get(userId);
  if (!clock) {
    try {
      clock = { ...EMPTY, ...(JSON.parse(localStorage.getItem(keyFor(userId)) ?? '{}') as Partial<Clock>) };
    } catch {
      clock = EMPTY;
    }
    cache.set(userId, clock);
  }
  return clock;
}

function write(userId: string, patch: Partial<Clock>) {
  const next = { ...readClock(userId), ...patch };
  cache.set(userId, next);
  localStorage.setItem(keyFor(userId), JSON.stringify(next));
  for (const l of Array.from(listeners)) l();
}

/** Give the system this user's alarms and timers, e.g. after signing in. */
export async function armClock(userId: string) {
  const { alarms, timers } = readClock(userId);
  await setAlarmGroup('alarms', alarmItems(alarms, Date.now()));
  await setAlarmGroup('timers', timerItems(timers, Date.now()));
}

export function saveAlarm(userId: string, alarm: Alarm): Promise<void> {
  const others = readClock(userId).alarms.filter((a) => a.id !== alarm.id);
  const alarms = [...others, alarm].sort((a, b) => a.time.localeCompare(b.time));
  write(userId, { alarms });
  return setAlarmGroup('alarms', alarmItems(alarms, Date.now()));
}

export function deleteAlarm(userId: string, id: string): Promise<void> {
  const alarms = readClock(userId).alarms.filter((a) => a.id !== id);
  write(userId, { alarms });
  return setAlarmGroup('alarms', alarmItems(alarms, Date.now()));
}

/** Newest first; `null` removes the timer. */
export function saveTimer(userId: string, id: string, timer: Timer | null): Promise<void> {
  const current = readClock(userId).timers;
  const exists = current.some((t) => t.id === id);
  const timers = timer ? (exists ? current.map((t) => (t.id === id ? timer : t)) : [timer, ...current]) : current.filter((t) => t.id !== id);
  write(userId, { timers });
  return setAlarmGroup('timers', timerItems(timers, Date.now()));
}

/** Habit reminders ring too, weekly, from the times set on each rhythm. */
export function armRhythms(rhythms: Rhythm[]): Promise<void> {
  return setAlarmGroup(
    'rhythms',
    rhythmReminders(rhythms).map(({ weekday, hour, minute, body }) => ({
      id: `rhythm-${weekday}-${hour}-${minute}`,
      title: body,
      body: 'Rhythm reminder',
      url: 'sprintroom://rhythms',
      vibrate: true,
      snoozeMinutes: 9,
      weekly: { hour, minute, days: [weekday - 1] },
    })),
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useClock(): Clock {
  const userId = useUserId();
  const read = () => readClock(userId);
  return useSyncExternalStore(subscribe, read, read);
}
