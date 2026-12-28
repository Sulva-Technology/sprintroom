/**
 * Alarm and timer rules. Pure: what should ring and when. The ringing itself is
 * done by the operating system (modules/sprint-alarm), so none of this has to be
 * running, online or signed in at the time.
 */
import type { AlarmAccess, AlarmSetting } from '../../modules/sprint-alarm';
import { WEEK_ORDER, WEEKDAYS } from './rhythms';

/** What the native side is given. Exactly one of `at`, `local` and `weekly` is set. */
export type AlarmItem = {
  id: string;
  title: string;
  body: string;
  /** Opened when the alarm is tapped, e.g. `sprintroom://focus`. */
  url: string;
  vibrate: boolean;
  snoozeMinutes: number;
  /** One of the app's own sounds, without `.wav`. Left out: the phone's alarm sound. */
  sound?: string;
  /** An instant, for things measured in elapsed time. */
  at?: number;
  /** A wall-clock moment, `2026-12-25T07:00`, that follows the phone's time zone. */
  local?: string;
  weekly?: { hour: number; minute: number; days: number[] };
};

export type Alarm = {
  id: string;
  label: string;
  /** `HH:MM`, 24-hour. */
  time: string;
  /** Days it repeats on, Sunday = 0. Empty: rings once, on `date`. */
  days: number[];
  date: string;
  enabled: boolean;
  snoozeMinutes: number;
  vibrate: boolean;
  taskId: string | null;
};

export const SNOOZE_CHOICES = [0, 5, 9, 15] as const;

const MINUTE = 60_000;
const two = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` on this phone's calendar. */
export function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** `HH:MM` on this phone's clock. */
export function localTime(ms: number): string {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

function instant(dateKey: string, time: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}

function nextWeekly(days: number[], time: string, now: number): number | null {
  const today = new Date(now);
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const at = instant(localDateKey(day.getTime()), time);
    if (at > now && days.includes(day.getDay())) return at;
  }
  return null;
}

/** When this alarm next rings, or null if it is off or has already rung. */
export function nextRing(alarm: Alarm, now: number): number | null {
  if (!alarm.enabled) return null;
  if (alarm.days.length) return nextWeekly(alarm.days, alarm.time, now);
  const at = instant(alarm.date, alarm.time);
  return at > now ? at : null;
}

/** The first day `time` is still ahead: today, or tomorrow if it has passed. */
export function nextDateFor(time: string, now: number): string {
  const today = localDateKey(now);
  if (instant(today, time) > now) return today;
  return nextDay(now);
}

function nextDay(now: number): string {
  const d = new Date(now);
  return localDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime());
}

/** Turn an alarm on. A one-time alarm whose moment has gone moves to the next time the clock says that. */
export function switchOn(alarm: Alarm, now: number): Alarm {
  const on = { ...alarm, enabled: true };
  return nextRing(on, now) === null ? { ...on, date: nextDateFor(alarm.time, now) } : on;
}

export function alarmItems(alarms: Alarm[], now: number): AlarmItem[] {
  return alarms
    .filter((a) => nextRing(a, now) !== null)
    .map((a) => {
      const [hour, minute] = a.time.split(':').map(Number);
      return {
        id: `alarm-${a.id}`,
        title: a.label || 'Alarm',
        body: a.taskId ? 'Tap to open the task' : 'SprintRoom alarm',
        url: a.taskId ? `sprintroom://task/${a.taskId}` : 'sprintroom://focus?view=alarms',
        vibrate: a.vibrate,
        snoozeMinutes: a.snoozeMinutes,
        ...(a.days.length ? { weekly: { hour, minute, days: [...a.days].sort() } } : { local: `${a.date}T${a.time}` }),
      };
    });
}

/** "Every day", "Weekdays", "Mon, Wed", "Tomorrow", "Fri 25 Dec". */
export function describeDays(alarm: Alarm, now: number): string {
  if (alarm.days.length === 7) return 'Every day';
  if (alarm.days.length) {
    const days = [...alarm.days].sort().join();
    if (days === '1,2,3,4,5') return 'Weekdays';
    if (days === '0,6') return 'Weekends';
    return WEEK_ORDER.filter((d) => alarm.days.includes(d)).map((d) => WEEKDAYS[d]).join(', ');
  }
  if (alarm.date === localDateKey(now)) return 'Today';
  if (alarm.date === nextDay(now)) return 'Tomorrow';
  return new Date(instant(alarm.date, '12:00')).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "in 7 h 12 min". Rounds up, so an alarm 30 seconds away is "in 1 min". */
export function describeWait(at: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((at - now) / MINUTE));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const parts = [days ? `${days} d` : '', hours ? `${hours} h` : '', minutes % 60 && !days ? `${minutes % 60} min` : ''];
  return `in ${parts.filter(Boolean).join(' ')}`;
}

// Timers

export type Timer = {
  id: string;
  label: string;
  durationMs: number;
  /** When it reaches zero, or null while paused. */
  endsAt: number | null;
  /** What was left when it was paused. */
  remainingMs: number;
};

export const MAX_TIMER_MS = 99 * 60 * MINUTE;

export function startTimer(id: string, label: string, durationMs: number, now: number): Timer {
  return { id, label, durationMs, endsAt: now + durationMs, remainingMs: durationMs };
}

export function timerLeft(t: Timer, now: number): number {
  return t.endsAt === null ? t.remainingMs : Math.max(0, t.endsAt - now);
}

export function pauseTimer(t: Timer, now: number): Timer {
  const left = timerLeft(t, now);
  return t.endsAt === null || left === 0 ? t : { ...t, endsAt: null, remainingMs: left };
}

export function resumeTimer(t: Timer, now: number): Timer {
  return t.endsAt === null ? { ...t, endsAt: now + t.remainingMs } : t;
}

/** One more minute; a timer that has finished runs again for that minute. */
export function addMinute(t: Timer, now: number): Timer {
  const left = Math.min(MAX_TIMER_MS, timerLeft(t, now) + MINUTE);
  return t.endsAt === null ? { ...t, remainingMs: left } : { ...t, endsAt: now + left };
}

export function timerItems(timers: Timer[], now: number): AlarmItem[] {
  return timers
    .filter((t) => t.endsAt !== null && t.endsAt > now)
    .map((t) => ({
      id: `timer-${t.id}`,
      title: t.label || 'Timer',
      body: `${describeDuration(t.durationMs)} timer finished`,
      url: 'sprintroom://focus?view=timers',
      vibrate: true,
      snoozeMinutes: 0,
      at: t.endsAt as number,
    }));
}

/** "4:05" or "1:04:05". Rounds up, so it reads 0:01 until it truly ends. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`;
}

export function describeDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const parts: [number, string][] = [
    [Math.floor(total / 3600), 'h'],
    [Math.floor((total % 3600) / 60), 'min'],
    [total % 60, 's'],
  ];
  return parts.filter(([n]) => n).map(([n, unit]) => `${n} ${unit}`).join(' ') || '0 s';
}

// iPhones before iOS 26

export type FallbackNotification = {
  key: string;
  item: AlarmItem;
  trigger: { kind: 'date'; at: number } | { kind: 'weekly'; weekday: number; hour: number; minute: number };
};

/** iOS drops pending notifications past 64 per app. A few are kept for the focus warning. */
export const FALLBACK_LIMIT = 60;
const FALLBACK_EVERY = 30_000;
const FALLBACK_RINGS = 10;

/**
 * Without AlarmKit the closest an app gets to ringing is one long-sounding
 * notification after another. Every alarm gets its first ring before any gets
 * repeats, and the soonest alarms get repeats first.
 */
export function fallbackNotifications(items: AlarmItem[], now: number): FallbackNotification[] {
  const upcoming = items
    .map((item) => ({ item, at: itemDue(item, now) }))
    .filter((x): x is { item: AlarmItem; at: number } => x.at !== null)
    .sort((a, b) => a.at - b.at);
  const first = upcoming.flatMap(({ item, at }): FallbackNotification[] => {
    if (!item.weekly) return [{ key: `${item.id}|0`, item, trigger: { kind: 'date', at } }];
    const { hour, minute, days } = item.weekly;
    return days.map((d) => ({ key: `${item.id}|w${d}`, item, trigger: { kind: 'weekly', weekday: d + 1, hour, minute } }));
  });
  const repeats = upcoming.flatMap(({ item, at }) =>
    Array.from({ length: FALLBACK_RINGS - 1 }, (_, i): FallbackNotification => ({
      key: `${item.id}|${i + 1}`,
      item,
      trigger: { kind: 'date', at: at + (i + 1) * FALLBACK_EVERY },
    })),
  );
  return [...first, ...repeats].slice(0, FALLBACK_LIMIT);
}

/** When an item next goes off, or null if its moment has passed. */
export function itemDue(item: AlarmItem, now: number): number | null {
  if (item.weekly) return nextWeekly(item.weekly.days, `${two(item.weekly.hour)}:${two(item.weekly.minute)}`, now);
  const at = item.local ? instant(...(item.local.split('T') as [string, string])) : (item.at as number);
  return at > now ? at : null;
}

/** What on this phone would stop an alarm being heard or seen, worst first. */
export function alarmProblems(access: AlarmAccess | null): { setting: AlarmSetting | 'app' | null; text: string }[] {
  if (!access) return [{ setting: null, text: 'Alarms only ring in the iPhone and Android apps.' }];
  const problems: { setting: AlarmSetting | 'app' | null; text: string }[] = [];
  if (access.engine === 'notifications') {
    problems.push({ setting: null, text: "This iOS version won't let apps ring in silent mode. Update to iOS 26 for full alarms." });
  } else if (!access.authorized && !access.canAsk) {
    problems.push({ setting: 'app', text: 'Alarms are switched off for SprintRoom.' });
  }
  if (access.audible === false) problems.push({ setting: 'audible', text: "Your phone's alarm volume is at zero." });
  if (access.exact === false) problems.push({ setting: 'exact', text: 'Android may ring late until you allow exact alarms.' });
  if (access.notifications === false) problems.push({ setting: 'notifications', text: "Notifications are off, so you won't see what is ringing." });
  if (access.fullScreen === false) problems.push({ setting: 'fullScreen', text: "Alarms can't fill the lock screen until you allow it." });
  return problems;
}

const clockFormat: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };

/** The time as this phone writes it: "7:05 AM" or "07:05". */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, clockFormat);
}

export function formatAlarmTime(time: string): string {
  return formatClock(instant('2026-01-01', time));
}

export function uses24Hour(): boolean {
  return !new Intl.DateTimeFormat(undefined, clockFormat).resolvedOptions().hour12;
}

/** The moment a picker should show for a stored day and time. */
export function toDate(dateKey: string, time: string): Date {
  return new Date(instant(dateKey, time));
}
