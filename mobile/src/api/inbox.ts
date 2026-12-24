/** Inbox, mirroring app/actions/notifications.ts. Rows are written only by DB triggers. */
import type { InboxNotification } from '@/core/notifications';
import { local, me } from '@/offline';

import { done, newestFirst, ok, type Result } from './result';

export type InboxItem = InboxNotification & { actor_name: string | null; task_title: string | null };

const LABEL = 'Marking the inbox read';

export async function listNotifications(userId: string, workspaceId: string): Promise<Result<InboxItem[]>> {
  const rows = local().where<InboxNotification>('notifications', { user_id: userId, workspace_id: workspaceId });
  return ok(
    newestFirst(rows, 'created_at')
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

export async function countUnread(workspaceId: string): Promise<Result<number>> {
  return ok(local().where('notifications', { user_id: me(), workspace_id: workspaceId, read_at: null }).length);
}

export async function markNotificationRead(id: string): Promise<Result> {
  local().update('notifications', id, { read_at: new Date().toISOString() }, LABEL);
  return done;
}

export async function markAllNotificationsRead(userId: string, workspaceId: string): Promise<Result> {
  for (const n of local().where<{ id: string }>('notifications', { user_id: userId, workspace_id: workspaceId, read_at: null })) {
    await markNotificationRead(n.id);
  }
  return done;
}
