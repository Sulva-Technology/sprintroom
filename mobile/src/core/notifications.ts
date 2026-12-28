/** Inbox notification copy. */
export type InboxNotification = {
  id: string;
  type: 'assigned' | 'comment' | 'blocked' | 'cheer' | 'nudge' | 'friend_joined' | string;
  body: string | null;
  task_id: string | null;
  actor_id: string | null;
  read_at: string | null;
  created_at: string;
};

export function notificationTitle(type: string, actorName: string | null | undefined): string {
  const who = actorName?.trim() || 'Someone';
  switch (type) {
    case 'assigned':
      return `${who} assigned you a task`;
    case 'comment':
      return `${who} commented on your task`;
    case 'blocked':
      return `${who} marked a task blocked`;
    case 'cheer':
      return `${who} cheered you on`;
    case 'nudge':
      return `${who} nudged you`;
    case 'friend_joined':
      return `${who} is now your accountability friend`;
    default:
      return `${who} updated a task`;
  }
}

export function unreadCount(items: Pick<InboxNotification, 'read_at'>[]): number {
  return items.filter((n) => !n.read_at).length;
}

/** The screen a notification opens, or null when there is nowhere to go. */
export function notificationUrl(n: Pick<InboxNotification, 'type' | 'task_id'>): string | null {
  if (['cheer', 'nudge', 'friend_joined'].includes(n.type)) return '/friends';
  return n.task_id ? `/task/${n.task_id}` : null;
}

const DAY_MS = 86_400_000;

/**
 * What to put on the lock screen, given the last inbox item this phone already
 * knew about (`since`, null the first time). Old news stays quiet.
 */
export function toAnnounce<T extends Pick<InboxNotification, 'created_at' | 'read_at'>>(
  items: T[],
  since: string | null,
  now: number,
): { announce: T[]; since: string } {
  const at = (n: T) => Date.parse(n.created_at);
  const newest = items.reduce((max, n) => Math.max(max, at(n)), since ? Date.parse(since) : 0);
  const fresh = since === null ? [] : items.filter((n) => !n.read_at && at(n) > Date.parse(since) && now - at(n) < DAY_MS);
  return { announce: fresh.sort((a, b) => at(a) - at(b)).slice(-3), since: new Date(newest).toISOString() };
}
