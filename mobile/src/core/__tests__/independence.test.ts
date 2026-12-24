import { describe, expect, it } from 'vitest';

import { isCompleteCode, isEmail, normalizeCode, passwordProblem } from '../auth';
import { cycleDaysLeft, cycleName, cycleProgress, newCycleDates } from '../cycles';
import { currencyForTimeZone, formatMoney, parseAmount, summarizeEntries } from '../finances';
import { canChangeRole, canEditProject, canLeaveWorkspace, canRemoveMember } from '../members';
import { diffRhythmTasks, MAX_RHYTHM_REMINDERS, parseTime, rhythmProblem, rhythmReminders, toLines, weekdayOf, type RhythmTask } from '../rhythms';
import { workspaceInitial } from '../workspace';

describe('sign-up and reset codes', () => {
  it('keeps only digits, so a pasted "123 456" works', () => {
    expect(normalizeCode(' 123 456\n')).toBe('123456');
    expect(isCompleteCode('12345')).toBe(false);
    expect(isCompleteCode('123456')).toBe(true);
    expect(isCompleteCode('12345678')).toBe(true);
  });
  it('checks email shape and password length', () => {
    expect(isEmail(' a@b.co ')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(passwordProblem('12345')).toMatch(/6 characters/);
    expect(passwordProblem('123456')).toBeNull();
  });
});

describe('member rules', () => {
  it('lets owners change anyone but themselves', () => {
    expect(canChangeRole('owner', 'admin', 'owner', false)).toBe(true);
    expect(canChangeRole('owner', 'owner', 'member', true)).toBe(false);
  });
  it('keeps admins away from owners', () => {
    expect(canChangeRole('admin', 'member', 'admin', false)).toBe(true);
    expect(canChangeRole('admin', 'member', 'owner', false)).toBe(false);
    expect(canChangeRole('admin', 'owner', 'member', false)).toBe(false);
    expect(canRemoveMember('admin', 'owner', false)).toBe(false);
    expect(canRemoveMember('member', 'viewer', false)).toBe(false);
  });
  it('never offers the last owner a way out that strands the team', () => {
    expect(canLeaveWorkspace('owner', 1)).toBe(false);
    expect(canLeaveWorkspace('owner', 2)).toBe(true);
    expect(canLeaveWorkspace('member', 1)).toBe(true);
  });
  it('lets a project creator edit, but an authorless project only admins', () => {
    expect(canEditProject('member', 'me', 'me')).toBe(true);
    expect(canEditProject('member', null, 'me')).toBe(false);
    expect(canEditProject('admin', null, 'me')).toBe(true);
  });
});

describe('workspaceInitial', () => {
  it('uses up to two words and survives odd names', () => {
    expect(workspaceInitial('Acme design team')).toBe('AD');
    expect(workspaceInitial('  acme ')).toBe('A');
    expect(workspaceInitial('🚀 Launch')).toBe('🚀L');
    expect(workspaceInitial('   ')).toBe('W');
  });
});

describe('cycles', () => {
  it('counts both ends of the range', () => {
    expect(newCycleDates('2026-12-24', 1)).toEqual({ starts_on: '2026-12-24', ends_on: '2026-12-30' });
    expect(newCycleDates('2026-12-24', 2).ends_on).toBe('2027-01-06');
    expect(cycleDaysLeft({ ends_on: '2026-12-30' }, '2026-12-24')).toBe(7);
    expect(cycleDaysLeft({ ends_on: '2026-12-30' }, '2026-12-30')).toBe(1);
    expect(cycleDaysLeft({ ends_on: '2026-12-30' }, '2027-01-02')).toBe(0);
  });
  it('names cycles like the web and the SQL rollover', () => {
    expect(cycleName('2026-12-24')).toBe('Cycle · Dec 24');
  });
  it('scores progress without dividing by zero', () => {
    expect(cycleProgress([]).percent).toBe(0);
    expect(cycleProgress([{ status: 'done' }, { status: 'doing' }, { status: 'today' }])).toEqual({
      total: 3, done: 1, inProgress: 1, notStarted: 1, percent: 33,
    });
  });
});

describe('rhythms', () => {
  const task = (id: string, title: string, day: number, time: string | null = null): RhythmTask => ({
    id, title, day_of_week: day, reminder_time: time,
  });

  it('folds one row per day into one line per habit', () => {
    expect(toLines([task('1', 'Plan', 1, '07:30:00'), task('2', 'Plan', 3, '07:30:00'), task('3', 'Review', 5)])).toEqual([
      { title: 'Plan', days: [1, 3], reminder: '07:30', was: 'Plan' },
      { title: 'Review', days: [5], reminder: '', was: 'Review' },
    ]);
  });
  it('keeps the ids of unchanged days, because completion history hangs off them', () => {
    const existing = [task('1', 'Plan', 1, '07:30:00'), task('2', 'Plan', 3, '07:30:00')];
    expect(diffRhythmTasks(existing, [{ title: 'Plan', days: [1, 5], reminder: '07:30' }])).toEqual({
      remove: ['2'],
      rename: [],
      insert: [{ title: 'Plan', day_of_week: 5, reminder_time: '07:30' }],
      reminderChanges: [],
    });
  });
  it('keeps the streak of a renamed habit, even when a new one takes its old name', () => {
    const existing = [task('1', 'Plan', 1), task('2', 'Plan', 3)];
    const lines = [{ title: 'Plan', days: [1], reminder: '' }, { title: 'Plan and pray', days: [1, 3], reminder: '', was: 'Plan' }];
    expect(diffRhythmTasks(existing, lines)).toEqual({
      remove: [],
      rename: [{ id: '1', title: 'Plan and pray' }, { id: '2', title: 'Plan and pray' }],
      insert: [{ title: 'Plan', day_of_week: 1, reminder_time: null }],
      reminderChanges: [],
    });
    // Renamed on the web while this phone was editing.
    expect(diffRhythmTasks(existing, [{ title: 'Plan', days: [1, 3], reminder: '', was: 'Old name' }]).remove).toEqual([]);
  });
  it('changes a reminder in place, including clearing it', () => {
    const existing = [task('1', 'Plan', 1, '07:30:00')];
    expect(diffRhythmTasks(existing, [{ title: 'Plan', days: [1], reminder: '8:00' }]).reminderChanges).toEqual([{ id: '1', reminder_time: '08:00' }]);
    expect(diffRhythmTasks(existing, [{ title: 'Plan', days: [1], reminder: '' }]).reminderChanges).toEqual([{ id: '1', reminder_time: null }]);
  });
  it('validates before saving', () => {
    const line = { title: 'Plan', days: [1], reminder: '' };
    expect(rhythmProblem('', [line])).toMatch(/name/);
    expect(rhythmProblem('AM', [{ ...line, title: ' ' }])).toMatch(/at least one habit/);
    expect(rhythmProblem('AM', [{ ...line, days: [] }])).toMatch(/at least one day/);
    expect(rhythmProblem('AM', [line, line])).toMatch(/twice/);
    expect(rhythmProblem('AM', [{ ...line, reminder: '25:00' }])).toMatch(/07:30/);
    expect(rhythmProblem('AM', [line])).toBeNull();
  });
  it('parses 24-hour times only', () => {
    expect(parseTime('7:05')).toBe('07:05');
    expect(parseTime('24:00')).toBeNull();
    expect(parseTime('7.05')).toBeNull();
  });
  it('merges habits due together and uses the OS weekday numbering (1 = Sunday)', () => {
    const rhythm = { id: 'r', name: 'AM', description: null, tasks: [task('1', 'Plan', 0, '07:30:00'), task('2', 'Pray', 0, '07:30:00'), task('3', 'Rest', 6)] };
    expect(rhythmReminders([rhythm])).toEqual([{ weekday: 1, hour: 7, minute: 30, body: 'Plan, Pray' }]);
  });
  it("stays under iOS's pending-notification limit", () => {
    const tasks = Array.from({ length: 80 }, (_, i) => task(String(i), `H${i}`, i % 7, `${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00`));
    expect(rhythmReminders([{ id: 'r', name: 'x', description: null, tasks }])).toHaveLength(MAX_RHYTHM_REMINDERS);
  });
  it('finds the weekday of a calendar date whatever the device timezone', () => {
    expect(weekdayOf('2026-12-24')).toBe(4);
  });
});

describe('finances', () => {
  it('adds up without floating point drift', () => {
    expect(summarizeEntries([{ type: 'income', amount: 0.1 }, { type: 'income', amount: '0.20' }, { type: 'expense', amount: 0.05 }, { type: 'adjustment', amount: 1 }])).toEqual({
      income: 0.3, expense: 0.05, balance: 1.25,
    });
  });
  it('accepts only amounts the column can hold', () => {
    expect(parseAmount('1,500.50')).toBe(1500.5);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
    expect(parseAmount('99999999999')).toBeNull();
  });
  it('formats in the chosen currency', () => {
    expect(currencyForTimeZone('Africa/Lagos')).toBe('NGN');
    expect(currencyForTimeZone('America/New_York')).toBe('USD');
    expect(formatMoney(-1500.5, 'NGN')).toBe('-₦1,500.50');
    expect(formatMoney(200, 'USD')).toBe('$200');
  });
});
