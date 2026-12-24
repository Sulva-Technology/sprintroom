import { describe, expect, it } from 'vitest';

import {
  addMinute,
  alarmItems,
  alarmProblems,
  describeDays,
  describeWait,
  FALLBACK_LIMIT,
  fallbackNotifications,
  formatCountdown,
  itemDue,
  nextRing,
  pauseTimer,
  resumeTimer,
  startTimer,
  switchOn,
  timerItems,
  timerLeft,
  type Alarm,
} from '../alarms';

// Local time throughout, so this passes in any time zone. Thursday 24 December 2026, 22:00.
const at = (d: number, h: number, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).getTime();
const now = at(24, 22);
const alarm = (patch: Partial<Alarm> = {}): Alarm => ({
  id: 'a',
  label: 'Up',
  time: '07:00',
  days: [],
  date: '2026-12-25',
  enabled: true,
  snoozeMinutes: 9,
  vibrate: true,
  taskId: null,
  ...patch,
});

describe('alarms', () => {
  it('rings a one-time alarm once, on its day', () => {
    expect(nextRing(alarm(), now)).toBe(at(25, 7));
    expect(nextRing(alarm(), at(25, 7))).toBeNull();
    expect(nextRing(alarm({ enabled: false }), now)).toBeNull();
  });

  it('rings a repeating alarm on its next chosen day, even a week away', () => {
    expect(nextRing(alarm({ days: [1, 2, 3, 4, 5] }), at(25, 7))).toBe(at(28, 7));
    expect(nextRing(alarm({ days: [4], time: '22:00' }), now)).toBe(at(31, 22));
  });

  it('moves a finished one-time alarm forward when it is switched back on', () => {
    const old = alarm({ date: '2026-12-01', enabled: false });
    expect(switchOn(old, now).date).toBe('2026-12-25');
    expect(switchOn({ ...old, time: '23:30' }, now).date).toBe('2026-12-24');
    // One still ahead keeps the day the user picked.
    expect(switchOn(alarm({ date: '2026-12-30' }), now).date).toBe('2026-12-30');
  });

  it('hands the phone wall-clock times, so alarms follow it across time zones', () => {
    const [once, weekly] = alarmItems([alarm(), alarm({ id: 'b', days: [5, 1] })], now);
    expect(once.local).toBe('2026-12-25T07:00');
    expect(weekly.weekly).toEqual({ hour: 7, minute: 0, days: [1, 5] });
    expect(alarmItems([alarm({ enabled: false }), alarm({ date: '2026-12-01' })], now)).toEqual([]);
  });

  it('describes itself', () => {
    expect(describeDays(alarm(), now)).toBe('Tomorrow');
    expect(describeDays(alarm({ days: [5, 4, 3, 2, 1] }), now)).toBe('Weekdays');
    expect(describeDays(alarm({ days: [0, 3] }), now)).toBe('Wed, Sun');
    expect(describeWait(at(25, 7, 12), now)).toBe('in 9 h 12 min');
    expect(describeWait(now + 30_000, now)).toBe('in 1 min');
  });
});

describe('timers', () => {
  const t = startTimer('t', 'Tea', 4 * 60_000, now);

  it('keeps its remaining time across a pause of any length', () => {
    const paused = pauseTimer(t, now + 60_000);
    expect(timerLeft(paused, now + 9_999_999)).toBe(180_000);
    expect(timerItems([paused], now)).toEqual([]);
    expect(resumeTimer(paused, now + 500_000).endsAt).toBe(now + 680_000);
  });

  it('adds a minute while running, paused or finished', () => {
    expect(addMinute(t, now).endsAt).toBe(now + 300_000);
    expect(addMinute(pauseTimer(t, now + 60_000), now).remainingMs).toBe(240_000);
    expect(addMinute(t, now + 900_000).endsAt).toBe(now + 960_000);
  });

  it('is finished only when it reaches zero', () => {
    expect(formatCountdown(timerLeft(t, now + 239_500))).toBe('0:01');
    expect(formatCountdown(timerLeft(t, now + 240_000))).toBe('0:00');
    expect(formatCountdown(3_845_000)).toBe('1:04:05');
  });
});

describe('iPhones without AlarmKit', () => {
  it('keeps ringing the soonest alarm and stays inside the iOS limit', () => {
    const items = [
      ...alarmItems([alarm({ days: [0, 1, 2, 3, 4, 5, 6] })], now),
      ...timerItems(Array.from({ length: 12 }, (_, i) => startTimer(`t${i}`, '', (i + 1) * 60_000, now)), now),
    ];
    const list = fallbackNotifications(items, now);
    expect(list).toHaveLength(FALLBACK_LIMIT);
    // Everything rings at least once: 12 timers and 7 weekdays.
    expect(list.filter((n) => /\|(0|w\d)$/.test(n.key))).toHaveLength(19);
    expect(list.filter((n) => n.item.id === 'timer-t0')).toHaveLength(10);
    expect(new Set(list.map((n) => n.key)).size).toBe(list.length);
  });

  it('drops alarms whose moment has passed', () => {
    expect(itemDue(alarmItems([alarm()], now)[0], at(25, 8))).toBeNull();
    expect(fallbackNotifications(alarmItems([alarm()], now), at(25, 8))).toEqual([]);
  });
});

it('names every setting that would silence an alarm', () => {
  expect(alarmProblems({ engine: 'clock', authorized: true, exact: true, notifications: true, fullScreen: true, audible: true })).toEqual([]);
  expect(
    alarmProblems({ engine: 'clock', authorized: true, exact: false, notifications: false, fullScreen: false, audible: false }).map((p) => p.setting),
  ).toEqual(['audible', 'exact', 'notifications', 'fullScreen']);
});
