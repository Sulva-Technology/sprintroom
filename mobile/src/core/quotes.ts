/**
 * Short lines from Atomic Habits by James Clear, word for word, for the moments
 * they help with. The web copy (lib/quotes.ts) and the phone copy
 * (mobile/src/core/quotes.ts) are the same file: change one, copy it over the
 * other (__tests__/habits.test.ts compares them).
 */
export const QUOTE_SOURCE = 'James Clear, Atomic Habits';

export type QuoteMoment = 'day' | 'slip' | 'win' | 'start' | 'team';

export const QUOTES: Record<QuoteMoment, readonly string[]> = {
  /** An ordinary day. */
  day: [
    'You do not rise to the level of your goals. You fall to the level of your systems.',
    'Habits are the compound interest of self-improvement.',
    'Success is the product of daily habits—not once-in-a-lifetime transformations.',
    'You should be far more concerned with your current trajectory than with your current results.',
    'Professionals stick to the schedule; amateurs let life get in the way.',
    'The most practical way to change who you are is to change what you do.',
    "Small habits don't add up. They compound.",
  ],
  /** After a missed day. */
  slip: [
    'Missing once is an accident. Missing twice is the start of a new habit.',
    "The breaking of a habit doesn't matter if the reclaiming of it is fast.",
    'The first mistake is never the one that ruins you. It is the spiral of repeated mistakes that follows.',
  ],
  /** Something just got done. */
  win: [
    'Every action you take is a vote for the type of person you wish to become.',
    'Each small win feeds your desire.',
    'The most effective form of motivation is progress.',
  ],
  /** Before the first step. */
  start: [
    'Make it easy to start and the rest will follow.',
    'All big things come from small beginnings.',
    "It's better to do less than you hoped than to do nothing at all.",
    'A habit must be established before it can be improved.',
  ],
  /** Where the team looks at itself. */
  team: ['Nothing sustains motivation better than belonging to the tribe.', 'Surround yourself with people who have the habits you want to have yourself.'],
};

/** The same quote all day, on every device, and the next one tomorrow. */
export function quoteFor(moment: QuoteMoment, dateKey: string): string {
  const quotes = QUOTES[moment];
  return quotes[Math.floor(Date.parse(`${dateKey}T00:00:00Z`) / 86_400_000) % quotes.length];
}
