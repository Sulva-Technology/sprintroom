/** Inbox, mirroring app/actions/notifications.ts. Rows are written only by DB triggers. */
import type { InboxNotification } from '@/core/notifications';
import { supabase } from '@/lib/supabase';

import type { Result } from './tasks';

export type InboxItem = InboxNotification & { actor_name: string | null; task_title: string | null };

export async function listNotifications(userId: string, workspaceId: string): Promise<Result<InboxItem[]>> {
  const { data, error } = await supabase
    .from('notifications')
    .select('id, type, body, task_id, actor_id, read_at, created_at, tasks(title)')
    .eq('user_id', userId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return { ok: false, error: error.message };

  const actorIds = Array.from(new Set((data ?? []).map((n) => n.actor_id).filter(Boolean))) as string[];
  const { data: actors } = actorIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', actorIds)
    : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
  const names = new Map((actors ?? []).map((a) => [a.id as string, (a.full_name || a.email) as string | null]));

  return {
    ok: true,
    data: (data ?? []).map((n) => ({
      id: n.id as string,
      type: n.type as string,
      body: (n.body as string | null) ?? null,
      task_id: (n.task_id as string | null) ?? null,
      actor_id: (n.actor_id as string | null) ?? null,
      read_at: (n.read_at as string | null) ?? null,
      created_at: n.created_at as string,
      actor_name: n.actor_id ? names.get(n.actor_id as string) ?? null : null,
      task_title: (n.tasks as unknown as { title?: string } | null)?.title ?? null,
    })),
  };
}

export async function markNotificationRead(id: string, userId: string): Promise<Result> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId);
  return error ? { ok: false, error: error.message } : { ok: true, data: undefined };
}

export async function markAllNotificationsRead(userId: string, workspaceId: string): Promise<Result> {
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('workspace_id', workspaceId)
    .is('read_at', null);
  return error ? { ok: false, error: error.message } : { ok: true, data: undefined };
}
