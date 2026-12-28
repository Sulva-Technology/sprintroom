import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ambienceFor, FOCUS_DONE_SOUND, FOCUS_SOUNDS, parseSoundChoice } from '../sounds';

const NOW = 1_000_000;
const running = { id: 's1', endsAtMs: NOW + 60_000 };

describe('parseSoundChoice', () => {
  it('starts with rain, so the first session is never silent', () => {
    expect(parseSoundChoice(null)).toEqual({ id: 'rain', sessionId: null });
  });
  it('remembers a pick, including silence', () => {
    expect(parseSoundChoice('{"id":"off","sessionId":"s1"}')).toEqual({ id: 'off', sessionId: 's1' });
  });
  it('survives a sound that no longer exists and a damaged value', () => {
    expect(parseSoundChoice('{"id":"whales"}').id).toBe('rain');
    expect(parseSoundChoice('{').id).toBe('rain');
    expect(parseSoundChoice('null').id).toBe('rain');
  });
});

describe('ambienceFor', () => {
  const rain = { id: 'rain', sessionId: 's1' } as const;
  it('plays while the session runs', () => {
    expect(ambienceFor(rain, running, NOW)).toBe('rain');
  });
  it('is quiet when paused, over, or with no session', () => {
    expect(ambienceFor(rain, { id: 's1', endsAtMs: null }, NOW)).toBeNull();
    expect(ambienceFor(rain, { id: 's1', endsAtMs: NOW }, NOW)).toBeNull();
    expect(ambienceFor(rain, null, NOW)).toBeNull();
  });
  it('is quiet when silence was picked', () => {
    expect(ambienceFor({ id: 'off', sessionId: 's1' }, running, NOW)).toBeNull();
  });
  it('does not start by itself for a session begun on another device', () => {
    expect(ambienceFor({ id: 'rain', sessionId: 'older' }, running, NOW)).toBeNull();
  });
});

describe('the sound files', () => {
  const file = (name: string) => fileURLToPath(new URL(`../../../${name}`, import.meta.url));
  it.each(FOCUS_SOUNDS.filter((s) => s.id !== 'off'))('$label ships inside the app, small enough to download on mobile data', ({ id }) => {
    expect(statSync(file(`assets/sounds/focus/${id}.m4a`)).size).toBeLessThan(1_200_000);
  });
  it('gives the finish bell to the phone, which plays it with the app closed', () => {
    expect(existsSync(file(`assets/sounds/${FOCUS_DONE_SOUND}.wav`))).toBe(true);
    expect(readFileSync(file('app.json'), 'utf8')).toContain(`./assets/sounds/${FOCUS_DONE_SOUND}.wav`);
  });
});
