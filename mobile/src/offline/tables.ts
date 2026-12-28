/** What the phone keeps a copy of, and the database rules the copy has to imitate. */
import { HISTORY_DAYS } from '@/core/habits';

export type TableSpec = {
  name: string;
  /** Keep only recent rows: these tables grow forever and old rows are never shown. */
  recent?: { column: string; days: number };
  /** Added by a later database update: until that has run, the phone treats it as empty instead of failing to sync. */
  optional?: boolean;
};

export const SYNCED_TABLES: TableSpec[] = [
  { name: 'workspace_members' },
  { name: 'workspaces' },
  { name: 'profiles' },
  { name: 'projects' },
  { name: 'cycles' },
  { name: 'tasks' },
  { name: 'task_comments' },
  { name: 'task_checklist_items' },
  { name: 'focus_sessions', recent: { column: 'started_at', days: 30 } },
  { name: 'task_activity', recent: { column: 'created_at', days: 14 } },
  { name: 'notifications', recent: { column: 'created_at', days: 60 } },
  { name: 'weekly_rhythm_templates' },
  { name: 'weekly_rhythm_tasks' },
  { name: 'weekly_rhythm_logs', recent: { column: 'completed_at', days: HISTORY_DAYS + 1 } },
  { name: 'task_reminders' },
  { name: 'financial_entries' },
  { name: 'friendships', optional: true },
  { name: 'friend_promises', optional: true },
  { name: 'friend_notes', recent: { column: 'created_at', days: 7 }, optional: true },
  // Read-only views: just what friends chose to share.
  { name: 'friend_habits', optional: true },
  { name: 'friend_habit_logs', recent: { column: 'completed_at', days: HISTORY_DAYS + 1 }, optional: true },
];

/** Everything about friends. A friend's cheer, nudge or arrival shows up as a notification, so these refresh with it. */
export const FRIEND_TABLES = SYNCED_TABLES.filter((t) => t.name.startsWith('friend')).map((t) => t.name);

/** In the supabase_realtime publication, so changes arrive live. The rest refresh with every full sync. */
export const LIVE_TABLES = [
  'workspace_members',
  'projects',
  'tasks',
  'focus_sessions',
  'task_comments',
  'task_activity',
  'financial_entries',
  'weekly_rhythm_logs',
  'notifications',
];

export const HAS_UPDATED_AT = new Set(['tasks', 'projects', 'weekly_rhythm_templates', 'profiles', 'friend_promises']);

/** ON DELETE CASCADE foreign keys between synced tables: child table → column → parent table. */
export const CASCADES: Record<string, Record<string, string>> = {
  tasks: { project_id: 'projects', parent_id: 'tasks' },
  task_comments: { task_id: 'tasks' },
  task_checklist_items: { task_id: 'tasks' },
  task_activity: { task_id: 'tasks', project_id: 'projects' },
  focus_sessions: { task_id: 'tasks' },
  notifications: { task_id: 'tasks' },
  financial_entries: { project_id: 'projects' },
  weekly_rhythm_tasks: { template_id: 'weekly_rhythm_templates' },
  weekly_rhythm_logs: { rhythm_task_id: 'weekly_rhythm_tasks' },
  task_reminders: { rhythm_task_id: 'weekly_rhythm_tasks' },
};

/** References a row can live without, so losing the parent must not lose the row. */
export const OPTIONAL_REFS = new Set(['tasks.cycle_id', 'focus_sessions.project_id', 'financial_entries.project_id']);

/** Unique keys besides the id. A clash means the same thing already exists, e.g. ticked on the web too. */
export const NATURAL_KEYS: Record<string, string[]> = {
  cycles: ['workspace_id', 'starts_on'],
  weekly_rhythm_logs: ['user_id', 'rhythm_task_id', 'completed_at'],
  friend_notes: ['from_id', 'to_id', 'kind', 'note_date'],
  friend_promises: ['user_id'],
};
