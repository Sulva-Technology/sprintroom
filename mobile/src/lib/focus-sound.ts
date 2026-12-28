/**
 * Background sound for focus sessions. The files ship inside the app, so it
 * plays offline, with the screen locked, and until the session ends. The end
 * itself is a real alarm (src/lib/alarms.ts).
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { FOCUS_SOUNDS, parseSoundChoice, type AmbienceId, type FocusSoundId, type SoundChoice } from '@/core/sounds';

const KEY = 'sprintroom.focusSound';
const PREVIEW_MS = 8_000;

const FILES: Record<AmbienceId, number> = {
  rain: require('../../assets/sounds/focus/rain.m4a'),
  ocean: require('../../assets/sounds/focus/ocean.m4a'),
  stream: require('../../assets/sounds/focus/stream.m4a'),
  forest: require('../../assets/sounds/focus/forest.m4a'),
  fire: require('../../assets/sounds/focus/fire.m4a'),
  clock: require('../../assets/sounds/focus/clock.m4a'),
  brown: require('../../assets/sounds/focus/brown.m4a'),
};
const START_BELL: number = require('../../assets/sounds/focus/start.m4a');

let choice: SoundChoice | null = null;
const listeners = new Set<() => void>();

const readChoice = () => (choice ??= parseSoundChoice(localStorage.getItem(KEY)));

/** Always a new object, so picking the same sound again restarts one that was stopped from the lock screen. */
function save(next: SoundChoice) {
  choice = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useFocusSound = () => useSyncExternalStore(subscribe, readChoice, readChoice);

/** Before a session a pick plays a few seconds of it; during one it plays from then on. */
export function pickFocusSound(id: FocusSoundId, sessionId: string | null) {
  save({ id, sessionId });
  if (sessionId) return;
  if (id === 'off') stopAmbience();
  else void play(id, Date.now() + PREVIEW_MS, false);
}

/** Call when a session starts on this phone. */
export function startFocusSound(sessionId: string) {
  const { id } = readChoice();
  save({ id, sessionId });
  if (id !== 'off') void ringStartBell();
}

let current: AudioPlayer | null = null;
let bell: AudioPlayer | null = null;
/** Goes up on every start and stop, so a slow start can tell it is no longer wanted. */
let turn = 0;

const prepare = () => setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });

export const playAmbience = (id: AmbienceId, untilMs: number) => play(id, untilMs, true);

async function play(id: AmbienceId, untilMs: number, lockScreen: boolean) {
  stopAmbience();
  const mine = turn;
  try {
    await prepare();
    if (mine !== turn) return;
    const player = createAudioPlayer(FILES[id], { updateInterval: 1000 });
    current = player;
    player.loop = true;
    // Checked on the player's own updates: Android stops JavaScript timers when the app is in the
    // background. It also catches the sound coming back after the alarm that interrupted it.
    player.addListener('playbackStatusUpdate', () => {
      if (current === player && Date.now() >= untilMs) stopAmbience();
    });
    // Android only keeps sound going behind a locked screen for a player with these controls.
    if (lockScreen) player.setActiveForLockScreen(true, { title: FOCUS_SOUNDS.find((s) => s.id === id)?.label, artist: 'SprintRoom focus' });
    player.play();
  } catch (e) {
    console.warn('Could not play the focus sound', e);
  }
}

export function stopAmbience() {
  turn++;
  const player = current;
  current = null;
  if (!player) return;
  player.pause();
  player.clearLockScreenControls();
  player.remove();
}

async function ringStartBell() {
  try {
    await prepare();
    bell?.remove();
    bell = createAudioPlayer(START_BELL);
    bell.play();
  } catch (e) {
    console.warn('Could not play the start bell', e);
  }
}
