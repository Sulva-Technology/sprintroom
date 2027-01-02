/** The tour: what each step says, and how far someone got. Phone only, so it has no web copy. */

export type TourStep = {
  id: 'welcome' | 'day' | 'focus' | 'habits' | 'friends' | 'alarms' | 'team';
  title: string;
  intro: string;
  /** What to do, in order. Button names must match the screens they are on. */
  how: string[];
  /** Opens the real screen. */
  tryIt?: { label: string; href: '/' | '/focus' | '/focus?view=alarms' | '/rhythm/edit' | '/friends' | '/workspace/members' };
};

export const TOUR: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to SprintRoom',
    intro: 'Decide what matters today, give it your full attention, and let good people hold you to it.',
    how: [],
  },
  {
    id: 'day',
    title: 'Plan your day',
    intro: 'My Day shows what is late, what is due and what comes next.',
    how: [
      'Type a task in the box at the top and press done on your keyboard.',
      'Tap a task to set its deadline, owner or priority.',
      'Finished? Open it and tap Mark done.',
    ],
    tryIt: { label: 'Add my first task', href: '/' },
  },
  {
    id: 'focus',
    title: 'Focus on one thing',
    intro: 'Pick a task, start the clock, and put the phone down. It rings when time is up.',
    how: [
      'Choose a length and a background sound, like rain or a fireplace.',
      'Hard to begin? Tap Just 2 minutes. Starting is the hard part.',
      'Mind wandered? Tap Distracted and carry on.',
    ],
    tryIt: { label: 'Start a focus session', href: '/focus' },
  },
  {
    id: 'habits',
    title: 'Build a small habit',
    intro: 'Habits live in Rhythms and show up on My Day, ready to tick.',
    how: [
      'Make it tiny: one page, one prayer, one push-up.',
      'Pick the days, and a reminder time if you want one.',
      'Missing one day is fine. Just never miss twice.',
    ],
    tryIt: { label: 'Create a habit', href: '/rhythm/edit' },
  },
  {
    id: 'friends',
    title: 'Bring a friend',
    intro: 'Two are better than one. Friends see only the habits you share, never your tasks or notes.',
    how: [
      'Tap Get a code and send it. They type it under Got a code?',
      'Switch on the habits they may see, and write your promise.',
      'Cheer them when they show up. Nudge them when they slip.',
    ],
    tryIt: { label: 'Invite a friend', href: '/friends' },
  },
  {
    id: 'alarms',
    title: 'Be on time',
    intro: 'Real alarms and timers, on the Focus tab. They ring with the app closed and no signal.',
    how: [
      'Tap Alarms, then New alarm. Repeat it on any days you like.',
      'Use Timers for anything short. Run several at once.',
      'Try Test alarm in 10 seconds, so you know your phone lets it ring.',
    ],
    tryIt: { label: 'Set an alarm', href: '/focus?view=alarms' },
  },
  {
    id: 'team',
    title: 'Work with your team',
    intro: 'Your work stays on this phone, so you can keep going without signal. Changes upload when you are back online.',
    how: [
      'Projects keeps related tasks together.',
      'Inbox tells you when someone assigns you work, comments or gets stuck.',
      'More has Members, Team pulse, Cycle, Finances and this tour.',
    ],
    tryIt: { label: 'Invite my team', href: '/workspace/members' },
  },
];

/** The step to show next, `done` once finished or skipped, or null if it was never opened. */
export type TourProgress = number | 'done' | null;

export function parseTour(saved: string | null): TourProgress {
  if (saved === null) return null;
  const step = Number(saved);
  return saved.trim() !== '' && Number.isInteger(step) && step >= 0 && step < TOUR.length ? step : 'done';
}

export function afterStep(step: number): Exclude<TourProgress, null> {
  return step + 1 < TOUR.length ? step + 1 : 'done';
}

/** The line under "How to use SprintRoom" in More. */
export function tourDetail(progress: TourProgress): string {
  return typeof progress === 'number' && progress > 0 ? `Carry on from step ${progress + 1} of ${TOUR.length}` : 'A short tour, step by step';
}
