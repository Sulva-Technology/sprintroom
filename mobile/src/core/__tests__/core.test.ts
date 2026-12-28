import { describe, expect, it } from 'vitest';

import { addDaysToKey, deadlineShortcuts } from '../dates';
import { computeFocusTimer, focusWarningAt, pausedSecondsToBank } from '../focus';
import { notificationTitle, notificationUrl, toAnnounce, unreadCount } from '../notifications';
import { computeTeamPulse, describeActivity, initials, timeAgo } from '../pulse';
import {
  currentCycle,
  dateKeyInTimeZone,
  describeDeadline,
  groupMyDay,
  isMyTask,
  pickDefaultProjectId,
  toDeadlineIso,
} from '../tasks';
import { canEdit, pickActiveWorkspaceId } from '../workspace';

describe('pickActiveWorkspaceId', () => {
  it('keeps the stored workspace while the user is still a member', () => {
    expect(pickActiveWorkspaceId('b', ['a', 'b'])).toBe('b');
  });
  it('falls back to the oldest membership when the stored one is stale', () => {
    expect(pickActiveWorkspaceId('gone', ['a', 'b'])).toBe('a');
    expect(pickActiveWorkspaceId(null, ['a', 'b'])).toBe('a');
  });
  it('returns undefined with no memberships', () => {
    expect(pickActiveWorkspaceId('a', [])).toBeUndefined();
  });
});

describe('canEdit', () => {
  it('treats viewers as read-only', () => {
    expect(canEdit('viewer')).toBe(false);
    expect(canEdit(undefined)).toBe(false);
    expect(canEdit('member')).toBe(true);
    expect(canEdit('owner')).toBe(true);
  });
});

describe('pickDefaultProjectId', () => {
  it('prefers General, case and space insensitive', () => {
    expect(
      pickDefaultProjectId([
        { id: '1', name: 'Alpha', created_at: '2026-01-01' },
        { id: '2', name: ' general ', created_at: '2026-02-01' },
      ]),
    ).toBe('2');
  });
  it('otherwise picks the oldest project', () => {
    expect(
      pickDefaultProjectId([
        { id: '1', name: 'B', created_at: '2026-03-01' },
        { id: '2', name: 'A', created_at: '2026-01-01' },
      ]),
    ).toBe('2');
    expect(pickDefaultProjectId([])).toBeUndefined();
  });
});

describe('toDeadlineIso', () => {
  it('pins date-only values to noon UTC', () => {
    expect(toDeadlineIso('2026-12-20')).toBe('2026-12-20T12:00:00.000Z');
  });
  it('rejects impossible and garbage dates', () => {
    expect(() => toDeadlineIso('2026-02-31')).toThrow();
    expect(() => toDeadlineIso('nope')).toThrow();
  });
  it('treats empty as no deadline', () => {
    expect(toDeadlineIso('')).toBeNull();
  });
});

describe('groupMyDay', () => {
  const base = { priority: 'medium', created_by: 'me', owner_id: 'me' as string | null };
  const tasks = [
    { ...base, id: 'late', status: 'backlog', deadline: '2026-12-18T12:00:00.000Z' },
    { ...base, id: 'doing', status: 'doing', deadline: null },
    { ...base, id: 'urgent', status: 'today', deadline: null, priority: 'urgent' },
    { ...base, id: 'later', status: 'backlog', deadline: '2026-12-25T12:00:00.000Z' },
    { ...base, id: 'done', status: 'done', deadline: null },
    { ...base, id: 'theirs', status: 'today', deadline: null, owner_id: 'other' },
  ];

  it('splits mine into overdue, today and up next, skipping done and others', () => {
    const g = groupMyDay(tasks, 'me', '2026-12-20');
    expect(g.overdue.map((t) => t.id)).toEqual(['late']);
    expect(g.today.map((t) => t.id)).toEqual(['doing', 'urgent']);
    expect(g.upNext.map((t) => t.id)).toEqual(['later']);
  });

  it('counts an unassigned task I created as mine', () => {
    expect(isMyTask({ owner_id: null, created_by: 'me' }, 'me')).toBe(true);
    expect(isMyTask({ owner_id: 'x', created_by: 'me' }, 'me')).toBe(false);
  });
});

describe('dates', () => {
  it('computes the calendar date in the user timezone', () => {
    const now = new Date('2026-12-20T02:00:00Z');
    expect(dateKeyInTimeZone(now, 'America/Los_Angeles')).toBe('2026-12-19');
    expect(dateKeyInTimeZone(now, 'Not/AZone')).toBe('2026-12-20');
  });
  it('describes deadlines relative to today', () => {
    expect(describeDeadline('2026-12-20T12:00:00.000Z', '2026-12-20')).toBe('Due today');
    expect(describeDeadline('2026-12-21T12:00:00.000Z', '2026-12-20')).toBe('Due tomorrow');
    expect(describeDeadline('2026-12-17T12:00:00.000Z', '2026-12-20')).toBe('3 days overdue');
    expect(describeDeadline(null, '2026-12-20')).toBeNull();
    expect(describeDeadline('2026-12-30T12:00:00.000Z', '2026-12-20')).toBe('Due Dec 30');
    expect(describeDeadline('2027-01-05T12:00:00.000Z', '2026-12-20')).toBe('Due Jan 5, 2027');
  });
  it('finds the running cycle', () => {
    const cycles = [
      { id: 'old', starts_on: '2026-12-01', ends_on: '2026-12-14', completed_at: null },
      { id: 'now', starts_on: '2026-12-15', ends_on: '2026-12-28', completed_at: null },
    ];
    expect(currentCycle(cycles, '2026-12-20')?.id).toBe('now');
  });
});

describe('computeFocusTimer', () => {
  const startedAt = '2026-12-20T10:00:00.000Z';
  const start = Date.parse(startedAt);

  it('counts down a running session and reports when it ends', () => {
    const t = computeFocusTimer({ now: start + 5 * 60_000, startedAt, durationMinutes: 25, status: 'active' });
    expect(t.remainingSeconds).toBe(20 * 60);
    expect(t.formattedTime).toBe('20:00');
    expect(t.endsAtMs).toBe(start + 25 * 60_000);
    expect(t.isComplete).toBe(false);
  });

  it('freezes while paused and has no end time', () => {
    const t = computeFocusTimer({
      now: start + 20 * 60_000,
      startedAt,
      durationMinutes: 25,
      status: 'active',
      pausedAt: new Date(start + 10 * 60_000).toISOString(),
    });
    expect(t.isPaused).toBe(true);
    expect(t.remainingSeconds).toBe(15 * 60);
    expect(t.endsAtMs).toBeNull();
  });

  it('pushes the end out by banked pause time', () => {
    const t = computeFocusTimer({
      now: start + 26 * 60_000,
      startedAt,
      durationMinutes: 25,
      status: 'active',
      totalPausedSeconds: 120,
    });
    expect(t.remainingSeconds).toBe(60);
    expect(t.endsAtMs).toBe(start + 27 * 60_000);
  });

  it('clamps at zero and completes', () => {
    const t = computeFocusTimer({ now: start + 60 * 60_000, startedAt, durationMinutes: 25, status: 'active' });
    expect(t.remainingSeconds).toBe(0);
    expect(t.isComplete).toBe(true);
  });

  it('shows a static clock before the device time is known', () => {
    const t = computeFocusTimer({ now: 0, startedAt, durationMinutes: 25, status: 'active' });
    expect(t.formattedTime).toBe('--:--');
    expect(t.remainingSeconds).toBe(25 * 60);
  });
});

describe('focus alarms', () => {
  it('warns a minute before the end, unless that has passed', () => {
    expect(focusWarningAt(10 * 60_000, 0, 10)).toBe(9 * 60_000);
    expect(focusWarningAt(10 * 60_000, 9.5 * 60_000, 10)).toBeNull();
    // Halfway through a two-minute start it would only interrupt.
    expect(focusWarningAt(2 * 60_000, 0, 2)).toBeNull();
  });
  it('banks pause time in whole seconds, never negative', () => {
    expect(pausedSecondsToBank('2026-12-20T10:00:00.000Z', Date.parse('2026-12-20T10:01:30.400Z'))).toBe(90);
    expect(pausedSecondsToBank('2026-12-20T10:00:00.000Z', Date.parse('2026-12-20T09:00:00.000Z'))).toBe(0);
  });
});

describe('computeTeamPulse', () => {
  const now = new Date('2026-12-20T15:00:00');
  const task = (over: Record<string, unknown>) => ({
    id: 't',
    title: 'T',
    status: 'doing',
    deadline: null,
    owner_id: 'u',
    project_id: 'p',
    blocked_reason: null,
    updated_at: now.toISOString(),
    ...over,
  });

  it('matches the web Team page definitions', () => {
    const pulse = computeTeamPulse(
      [
        task({ id: 'blocked', status: 'blocked' }),
        task({ id: 'overdue', status: 'today', deadline: '2026-12-19T12:00:00.000Z' }),
        task({ id: 'done-late', status: 'done', deadline: '2026-12-19T12:00:00.000Z' }),
        task({ id: 'silent', updated_at: '2026-12-18T10:00:00.000Z' }),
      ],
      [
        { id: 's1', user_id: 'a', status: 'active', started_at: now.toISOString(), task_id: null },
        { id: 's2', user_id: 'b', status: 'completed', started_at: new Date('2026-12-20T09:00:00').toISOString(), task_id: null },
        { id: 's3', user_id: 'b', status: 'completed', started_at: new Date('2026-12-19T09:00:00').toISOString(), task_id: null },
      ],
      now,
    );
    expect(pulse.activeNow.map((s) => s.id)).toEqual(['s1']);
    expect(pulse.focusSessionsToday).toBe(1);
    expect(pulse.blocked.map((t) => t.id)).toEqual(['blocked']);
    expect(pulse.overdueCount).toBe(1);
    expect(pulse.silent.map((t) => t.id)).toEqual(['silent']);
  });

  it('formats names and times', () => {
    expect(initials('Ada  Lovelace King')).toBe('AL');
    expect(initials('')).toBe('?');
    expect(timeAgo('2026-12-20T14:55:00', now.getTime())).toBe('5m ago');
    expect(timeAgo('2026-12-18T15:00:00', now.getTime())).toBe('2d ago');
    expect(timeAgo('2026-12-18T15:00:00', 0)).toBe('');
  });
});

describe('inbox copy', () => {
  it('names the actor and falls back to Someone', () => {
    expect(notificationTitle('assigned', 'Ada')).toBe('Ada assigned you a task');
    expect(notificationTitle('blocked', null)).toBe('Someone marked a task blocked');
    expect(unreadCount([{ read_at: null }, { read_at: 'x' }])).toBe(1);
  });

  it('opens the right screen', () => {
    expect(notificationUrl({ type: 'nudge', task_id: null })).toBe('/friends');
    expect(notificationUrl({ type: 'comment', task_id: 't' })).toBe('/task/t');
    expect(notificationUrl({ type: 'comment', task_id: null })).toBeNull();
  });

  it('rings for what is new, once, and never for old news', () => {
    const now = Date.parse('2026-12-28T12:00:00Z');
    const item = (created_at: string, read_at: string | null = null) => ({ created_at, read_at });
    const old = item('2026-12-28T09:00:00Z');
    // First run on this phone: a full inbox must not all ring at once.
    const first = toAnnounce([old], null, now);
    expect(first).toEqual({ announce: [], since: '2026-12-28T09:00:00.000Z' });
    const fresh = item('2026-12-28T11:59:00+00:00');
    const second = toAnnounce([fresh, old], first.since, now);
    expect(second.announce).toEqual([fresh]);
    expect(toAnnounce([fresh, old], second.since, now)).toEqual({ announce: [], since: second.since });
    // Read on the web already, or from days ago when the phone was off.
    expect(toAnnounce([item('2026-12-28T11:59:00Z', 'x'), item('2026-12-26T11:59:00Z')], '2026-12-25T00:00:00Z', now).announce).toEqual([]);
    // An empty inbox still marks a start, so the first cheer ever rings.
    expect(toAnnounce([fresh], toAnnounce([], null, now).since, now).announce).toEqual([fresh]);
  });
});

describe('deadline shortcuts', () => {
  it('adds calendar days across month ends', () => {
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('offers today, tomorrow and next Monday', () => {
    // 2026-12-20 is a Sunday, so next week starts the following day.
    expect(deadlineShortcuts('2026-12-20').map((d) => d.value)).toEqual(['2026-12-20', '2026-12-21', '2026-12-21']);
    // From a Monday, "next week" is seven days out, never today.
    expect(deadlineShortcuts('2026-12-21')[2].value).toBe('2026-12-28');
  });
});

describe('describeActivity', () => {
  it('reads focus and assignment rows in plain English', () => {
    expect(describeActivity('focus_session_completed')).toBe('finished a focus session on');
    expect(describeActivity('assigned')).toBe('assigned');
    expect(describeActivity('something_new')).toBe('updated');
  });
});
