/** Inbox, mirroring app/actions/notifications.ts. Rows are written only by DB triggers. */
import type { InboxNotification } from '@/core/notifications';
import { local, me } from '@/offline';

import { done, newestFirst, ok, type Result } from './result';

export type InboxItem = InboxNotification & { actor_name: string | null; task_title: string | null };

/** This workspace's items, and friends' words, which belong to no workspace. */
const inbox = (userId: string, workspaceId: string, match: Record<string, unknown> = {}) =>
  local()
    .where<InboxNotification & { workspace_id: string | null }>('notifications', { user_id: userId, ...match })
    .filter((n) => !n.workspace_id || n.workspace_id === workspaceId);

const LABEL = 'Marking the inbox read';

export async function listNotifications(userId: string, workspaceId: string): Promise<Result<InboxItem[]>> {
  return ok(
    newestFirst(inbox(userId, workspaceId), 'created_at')
      .slice(0, 100)
      .map((n) => {
        const actor = local().get<{ full_name: string | null; email: string | null }>('profiles', n.actor_id);
        return {
          ...n,
          actor_name: actor?.full_name || actor?.email || null,
          task_title: local().get<{ title: string }>('tasks', n.task_id)?.title ?? null,
        };
      }),
  );
}

/** Every unread item of mine, whichever workspace it came from, for the lock screen. */
export function unreadItems(): (InboxNotification & { actor_name: string | null })[] {
  return local()
    .where<InboxNotification>('notifications', { user_id: me(), read_at: null })
    .map((n) => {
      const actor = local().get<{ full_name: string | null; email: string | null }>('profiles', n.actor_id);
      return { ...n, actor_name: actor?.full_name || actor?.email || null };
    });
}

export async function countUnread(workspaceId: string): Promise<Result<number>> {
  return ok(inbox(me(), workspaceId, { read_at: null }).length);
}

export async function markNotificationRead(id: string): Promise<Result> {
  local().update('notifications', id, { read_at: new Date().toISOString() }, LABEL);
  return done;
}

export async function markAllNotificationsRead(userId: string, workspaceId: string): Promise<Result> {
  for (const n of inbox(userId, workspaceId, { read_at: null })) {
    await markNotificationRead(n.id);
  }
  return done;
}
