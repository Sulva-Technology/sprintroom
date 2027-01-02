import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { afterStep, parseTour, TOUR, tourDetail } from '../tour';

describe('tour progress', () => {
  it('tells never opened, half way and finished apart', () => {
    expect(parseTour(null)).toBeNull();
    expect(parseTour('0')).toBe(0);
    expect(parseTour('3')).toBe(3);
    expect(parseTour('done')).toBe('done');
  });
  it('never reopens by itself or points past the end because of a bad or old value', () => {
    for (const bad of ['', 'x', '-1', '1.5', String(TOUR.length), 'NaN']) expect(parseTour(bad)).toBe('done');
  });
  it('walks every step once, then ends', () => {
    let at: ReturnType<typeof afterStep> = 0;
    let seen = 0;
    while (typeof at === 'number') {
      seen++;
      at = afterStep(at);
    }
    expect([seen, at]).toEqual([TOUR.length, 'done']);
  });
  it('offers to carry on only when there is something to carry on from', () => {
    expect(tourDetail(3)).toBe(`Carry on from step 4 of ${TOUR.length}`);
    expect(tourDetail(0)).toBe(tourDetail('done'));
  });
});

describe('tour content', () => {
  const src = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

  it('sends people to screens that exist', () => {
    for (const { tryIt } of TOUR) {
      if (!tryIt) continue;
      const path = tryIt.href.split('?')[0].replace(/^\/$/, '/index');
      expect([`app${path}.tsx`, `app/(tabs)${path}.tsx`].some((f) => existsSync(src(f))), tryIt.href).toBe(true);
    }
  });
  it('names buttons the way the screens do, so a rename there shows up here', () => {
    const named: [string, string][] = [
      ['Mark done', 'app/task/[id].tsx'],
      ['Just 2 minutes', 'app/(tabs)/focus.tsx'],
      ['Distracted', 'app/(tabs)/focus.tsx'],
      ['Get a code', 'app/friends.tsx'],
      ['Got a code?', 'app/friends.tsx'],
      ['New alarm', 'components/alarms-panel.tsx'],
      ['Test alarm in 10 seconds', 'components/alarms-panel.tsx'],
    ];
    const words = TOUR.flatMap((s) => s.how).join('\n');
    for (const [name, file] of named) {
      expect(words).toContain(name);
      expect(readFileSync(src(file), 'utf8'), file).toContain(name);
    }
  });
});
