import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl } from 'react-native';

import { getProject } from '@/api/projects';
import { listTasksWhere } from '@/api/tasks';
import { TaskRow } from '@/components/task-row';
import { Body, Button, Chip, ChipRow, Empty, ErrorBanner, Loading, Screen } from '@/components/ui';
import { canEditProject } from '@/core/members';
import { dateKeyInTimeZone, STATUS_LABELS, TASK_STATUSES, type TaskStatus } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { space, useColors } from '@/lib/theme';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

export default function ProjectScreen() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { memberships, profile } = useWorkspace();
  const [filter, setFilter] = useState<TaskStatus | 'open'>('open');

  const { data, error, refreshing, reload } = useData(
    `project:${id}`,
    async () => {
      const [project, tasks] = await Promise.all([getProject(id), listTasksWhere('project_id', id)]);
      if (!project.ok) return project;
      if (!tasks.ok) return tasks;
      return { ok: true as const, data: { project: project.data, tasks: tasks.data } };
    },
    [{ table: 'tasks', filter: `project_id=eq.${id}` }],
  );

  if (!data) {
    return error ? (
      <Screen edges={[]}>
        <ErrorBanner message={error} />
      </Screen>
    ) : (
      <Loading />
    );
  }

  const { project, tasks } = data;
  const role = memberships.find((m) => m.workspaceId === project.workspace_id)?.role;
  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone);
  const count = (s: TaskStatus) => tasks.filter((t) => t.status === s).length;
  const shown = tasks.filter((t) => (filter === 'open' ? t.status !== 'done' : t.status === filter));

  return (
    <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <Stack.Screen options={{ title: project.name }} />
      <ErrorBanner message={error} />
      {project.description ? <Body muted style={{ marginBottom: space.md }}>{project.description}</Body> : null}
      <ChipRow>
        <Chip label={`Open · ${tasks.length - count('done')}`} selected={filter === 'open'} onPress={() => setFilter('open')} />
        {TASK_STATUSES.map((s) => (
          <Chip key={s} label={`${STATUS_LABELS[s]} · ${count(s)}`} selected={filter === s} onPress={() => setFilter(s)} />
        ))}
      </ChipRow>
      {shown.length === 0 ? <Empty title="Nothing here" /> : shown.map((t) => <TaskRow key={t.id} task={t} todayKey={todayKey} />)}
      {canEdit(role) ? (
        <Button
          label="Add task"
          onPress={() => router.push({ pathname: '/task/new', params: { projectId: project.id } })}
          style={{ marginTop: space.md }}
        />
      ) : null}
      {canEditProject(role, project.created_by, userId) ? (
        <Button
          label="Edit project"
          variant="ghost"
          onPress={() => router.push({ pathname: '/project/edit', params: { id: project.id } })}
          style={{ marginTop: space.sm }}
        />
      ) : null}
    </Screen>
  );
}
