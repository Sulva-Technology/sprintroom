/** What can play while a focus session runs. The files are in assets/sounds/focus. */
export const FOCUS_SOUNDS = [
  { id: 'rain', label: 'Rain' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'stream', label: 'Stream' },
  { id: 'forest', label: 'Forest' },
  { id: 'fire', label: 'Fireplace' },
  { id: 'clock', label: 'Clock' },
  { id: 'brown', label: 'Brown noise' },
  { id: 'off', label: 'Silent' },
] as const;

export type FocusSoundId = (typeof FOCUS_SOUNDS)[number]['id'];
export type AmbienceId = Exclude<FocusSoundId, 'off'>;

/** The finish bell, as named in the phone's own sound folder. */
export const FOCUS_DONE_SOUND = 'focus_done';

export type SoundChoice = {
  id: FocusSoundId;
  /** The session this phone is playing for. One started on the web stays quiet here until asked. */
  sessionId: string | null;
};

export function parseSoundChoice(saved: string | null): SoundChoice {
  try {
    const value = JSON.parse(saved ?? '{}') as Partial<SoundChoice>;
    const known = FOCUS_SOUNDS.find((s) => s.id === value.id);
    return { id: known?.id ?? 'rain', sessionId: typeof value.sessionId === 'string' ? value.sessionId : null };
  } catch {
    return { id: 'rain', sessionId: null };
  }
}

/** What should be playing now, or null for silence. `endsAtMs` is null while a session is paused. */
export function ambienceFor(choice: SoundChoice, session: { id: string; endsAtMs: number | null } | null, now: number): AmbienceId | null {
  if (!session || session.endsAtMs === null || session.endsAtMs <= now) return null;
  if (choice.id === 'off' || choice.sessionId !== session.id) return null;
  return choice.id;
}
