/** Team pulse data for the active workspace, same queries as the web Team page. */
import type { PulseSession, PulseTask } from '@/core/pulse';
import { supabase } from '@/lib/supabase';

import { listMembers, type Member, type Result } from './tasks';

export type ActivityItem = {
  id: string;
  type: string;
  body: string | null;
  user_id: string | null;
  task_id: string | null;
  created_at: string;
  task_title: string | null;
};

export type TeamData = {
  members: Member[];
  tasks: PulseTask[];
  sessions: PulseSession[];
  activity: ActivityItem[];
};

export async function loadTeamData(workspaceId: string): Promise<Result<TeamData>> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const [members, tasksRes, sessionsRes, activityRes] = await Promise.all([
    listMembers(workspaceId),
    supabase
      .from('tasks')
      .select('id, title, status, deadline, owner_id, project_id, blocked_reason, updated_at')
      .eq('workspace_id', workspaceId),
    supabase
      .from('focus_sessions')
      .select('id, user_id, status, started_at, task_id')
      .eq('workspace_id', workspaceId)
      .gte('started_at', sevenDaysAgo),
    supabase
      .from('task_activity')
      .select('id, type, body, user_id, task_id, created_at, tasks(title)')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  if (!members.ok) return members;
  const error = tasksRes.error ?? sessionsRes.error ?? activityRes.error;
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    data: {
      members: members.data,
      tasks: (tasksRes.data ?? []) as PulseTask[],
      sessions: (sessionsRes.data ?? []) as PulseSession[],
      activity: (activityRes.data ?? []).map((a) => ({
        id: a.id as string,
        type: a.type as string,
        body: (a.body as string | null) ?? null,
        user_id: (a.user_id as string | null) ?? null,
        task_id: (a.task_id as string | null) ?? null,
        created_at: a.created_at as string,
        task_title: (a.tasks as unknown as { title?: string } | null)?.title ?? null,
      })),
    },
  };
}
