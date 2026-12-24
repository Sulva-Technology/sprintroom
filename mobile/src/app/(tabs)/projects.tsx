import { router } from 'expo-router';
import { RefreshControl } from 'react-native';

import { listProjectSummaries } from '@/api/projects';
import { Button, Empty, ErrorBanner, Loading, Row, Screen, Title } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { canEdit } from '@/core/workspace';
import { useColors } from '@/lib/theme';
import { useData } from '@/lib/use-data';
import { useWorkspace } from '@/providers/workspace';

function Projects() {
  const c = useColors();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace!.workspaceId;
  const { data, error, loading, refreshing, reload } = useData(
    `projects:${workspaceId}`,
    () => listProjectSummaries(workspaceId),
    [
      { table: 'projects', filter: `workspace_id=eq.${workspaceId}` },
      { table: 'tasks', filter: `workspace_id=eq.${workspaceId}` },
    ],
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <Title subtitle={activeWorkspace!.name}>Projects</Title>
      <ErrorBanner message={error} />
      {loading ? <Loading /> : null}
      {data?.length === 0 ? <Empty title="No projects yet" body="A project groups the tasks for one goal." /> : null}
      {data?.map((p) => (
        <Row
          key={p.id}
          title={p.name}
          detail={p.open + p.done === 0 ? 'No tasks yet' : `${p.open} open · ${p.done} done`}
          onPress={() => router.push({ pathname: '/project/[id]', params: { id: p.id } })}
        />
      ))}
      {canEdit(activeWorkspace!.role) ? (
        <Button label="New project" onPress={() => router.push('/project/edit')} style={{ marginTop: 8 }} />
      ) : null}
    </Screen>
  );
}

export default function ProjectsScreen() {
  return (
    <WorkspaceGate>
      <Projects />
    </WorkspaceGate>
  );
}
