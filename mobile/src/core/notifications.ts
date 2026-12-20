/** Inbox notification copy. `type` is constrained by the DB to these three. */
export type InboxNotification = {
  id: string;
  type: 'assigned' | 'comment' | 'blocked' | string;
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
    default:
      return `${who} updated a task`;
  }
}

export function unreadCount(items: Pick<InboxNotification, 'read_at'>[]): number {
  return items.filter((n) => !n.read_at).length;
}
