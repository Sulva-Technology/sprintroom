/** How far each person got in the tour. Kept on this phone, like alarms. */
import { useSyncExternalStore } from 'react';

import { parseTour, type TourProgress } from '@/core/tour';

const keyFor = (userId: string) => `sprintroom.tour.${userId}`;
const listeners = new Set<() => void>();

export const readTour = (userId: string): TourProgress => parseTour(localStorage.getItem(keyFor(userId)));

export function saveTour(userId: string, progress: Exclude<TourProgress, null>) {
  localStorage.setItem(keyFor(userId), String(progress));
  for (const l of Array.from(listeners)) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useTour(userId: string): TourProgress {
  return useSyncExternalStore(subscribe, () => readTour(userId));
}
