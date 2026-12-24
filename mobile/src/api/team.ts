/** Team pulse data for the active workspace, same figures as the web Team page. */
import type { PulseSession, PulseTask } from '@/core/pulse';
import { local } from '@/offline';

import { newestFirst, ok, type Result } from './result';
import { listMembers, type Member } from './tasks';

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
  const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const members = await listMembers(workspaceId);
  if (!members.ok) return members;
  const inWorkspace = { workspace_id: workspaceId };
  return ok({
    members: members.data,
    tasks: local().where<PulseTask>('tasks', inWorkspace),
    sessions: local()
      .where<PulseSession>('focus_sessions', inWorkspace)
      .filter((s) => Date.parse(String(s.started_at)) >= since),
    activity: newestFirst(local().where<Omit<ActivityItem, 'task_title'>>('task_activity', inWorkspace), 'created_at')
      .slice(0, 30)
      .map((a) => ({ ...a, task_title: local().get<{ title: string }>('tasks', a.task_id)?.title ?? null })),
  });
}
