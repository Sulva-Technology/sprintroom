/**
 * Team pulse numbers. Same definitions as the web Team page
 * (app/dashboard/team/page.tsx) so the phone and the desktop never disagree:
 *
 *  - active now     = focus sessions with status 'active'
 *  - focus today    = sessions completed that started since local midnight
 *  - blocked        = tasks with status 'blocked'
 *  - overdue        = open tasks whose deadline has passed
 *  - silent         = tasks in 'doing' not updated for 24h
 */

export type PulseTask = {
  id: string;
  title: string;
  status: string;
  deadline: string | null;
  owner_id: string | null;
  project_id: string;
  blocked_reason: string | null;
  updated_at: string | null;
};

export type PulseSession = {
  id: string;
  user_id: string;
  status: string;
  started_at: string;
  task_id: string | null;
};

export type TeamPulse = {
  activeNow: PulseSession[];
  focusSessionsToday: number;
  blocked: PulseTask[];
  overdueCount: number;
  silent: PulseTask[];
};

export function computeTeamPulse(tasks: PulseTask[], sessions: PulseSession[], now: Date): TeamPulse {
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const oneDayAgo = now.getTime() - 24 * 60 * 60 * 1000;

  return {
    activeNow: sessions.filter((s) => s.status === 'active'),
    focusSessionsToday: sessions.filter((s) => s.status === 'completed' && new Date(s.started_at) >= todayStart).length,
    blocked: tasks.filter((t) => t.status === 'blocked'),
    overdueCount: tasks.filter((t) => t.status !== 'done' && t.deadline && new Date(t.deadline) < now).length,
    silent: tasks.filter((t) => t.status === 'doing' && t.updated_at !== null && new Date(t.updated_at).getTime() < oneDayAgo),
  };
}

export function initials(name: string | null | undefined): string {
  if (!name || !name.trim()) return '?';
  return name
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

/** "just now", "5m ago", "3h ago", "2d ago". */
export function timeAgo(iso: string, now: number): string {
  if (now <= 0) return ''; // clock not read yet
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Plain-English line for an activity row. */
export function describeActivity(type: string): string {
  switch (type) {
    case 'focus_session_started':
      return 'started a focus session on';
    case 'focus_session_completed':
      return 'finished a focus session on';
    case 'focus_session_cancelled':
      return 'cancelled a focus session on';
    case 'focus_session_abandoned':
      return 'abandoned a focus session on';
    case 'assigned':
      return 'assigned';
    case 'unassigned':
      return 'unassigned';
    case 'comment':
      return 'commented on';
    case 'status_change':
    case 'status_changed':
      return 'moved';
    default:
      return 'updated';
  }
}
