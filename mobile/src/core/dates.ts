/** Add whole days to a `YYYY-MM-DD` key, in calendar terms (no timezone drift). */
export function addDaysToKey(key: string, days: number): string {
  const d = new Date(`${key}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Quick deadline choices relative to today. "Next week" means next Monday. */
export function deadlineShortcuts(todayKey: string): { label: string; value: string }[] {
  const weekday = new Date(`${todayKey}T12:00:00.000Z`).getUTCDay(); // 0 = Sunday
  const daysToMonday = ((8 - weekday) % 7) || 7;
  return [
    { label: 'Today', value: todayKey },
    { label: 'Tomorrow', value: addDaysToKey(todayKey, 1) },
    { label: 'Next week', value: addDaysToKey(todayKey, daysToMonday) },
  ];
}
