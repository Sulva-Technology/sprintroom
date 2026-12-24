import { RefreshControl } from 'react-native';

import { loadCycles, startCycle } from '@/api/cycles';
import { TaskRow } from '@/components/task-row';
import { Body, Button, Card, ErrorBanner, Loading, ProgressBar, Row, Screen, SectionHeader } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { cycleDaysLeft, cycleProgress } from '@/core/cycles';
import { dateKeyInTimeZone } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

const GROUPS = [
  { title: 'In progress', match: (s: string) => s === 'doing' || s === 'review' || s === 'blocked' },
  { title: 'Not started', match: (s: string) => s === 'backlog' || s === 'today' },
  { title: 'Done', match: (s: string) => s === 'done' },
];

function CycleView() {
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspace, profile } = useWorkspace();
  const workspaceId = activeWorkspace!.workspaceId;
  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone);
  const { busy, error: startError, run } = useAction();
  const { data, error, refreshing, reload } = useData(`cycle:${workspaceId}:${todayKey}`, () => loadCycles(workspaceId, todayKey), [
    { table: 'tasks', filter: `workspace_id=eq.${workspaceId}` },
  ]);

  const start = async (weeks: 1 | 2) => {
    if ((await run(`start-${weeks}`, () => startCycle(workspaceId, weeks, todayKey, userId))).ok) void reload();
  };

  if (!data && !error) return <Loading />;
  const progress = data ? cycleProgress(data.tasks) : null;

  return (
    <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <ErrorBanner message={error ?? startError} />
      {data && !data.current ? (
        <Card>
          <Body style={{ fontWeight: '700', fontSize: 17 }}>No cycle is running</Body>
          <Body muted style={{ marginTop: space.xs }}>
            A cycle is what the team commits to for the next week or two. Unfinished work rolls into the next one automatically.
          </Body>
          {canEdit(activeWorkspace!.role) ? (
            <>
              <Button label="Start a 1-week cycle" onPress={() => void start(1)} loading={busy === 'start-1'} disabled={busy !== null} style={{ marginTop: space.lg }} />
              <Button label="Start a 2-week cycle" variant="secondary" onPress={() => void start(2)} loading={busy === 'start-2'} disabled={busy !== null} style={{ marginTop: space.sm }} />
            </>
          ) : null}
        </Card>
      ) : null}

      {data?.current && progress ? (
        <>
          <Card>
            <Body style={{ fontWeight: '700', fontSize: 20 }}>{data.current.name}</Body>
            <Body muted style={{ marginBottom: space.md }}>
              {data.current.starts_on} to {data.current.ends_on} · {cycleDaysLeft(data.current, todayKey)} days left
            </Body>
            <ProgressBar percent={progress.percent} />
            <Body muted style={{ marginTop: space.sm }}>
              {progress.done} of {progress.total} done · {progress.inProgress} in progress
            </Body>
          </Card>
          {data.tasks.length === 0 ? (
            <Body muted style={{ marginTop: space.lg }}>
              Quick-added tasks join this cycle. For an existing task, open it and turn on This cycle.
            </Body>
          ) : null}
          {GROUPS.map((g) => {
            const items = data.tasks.filter((t) => g.match(t.status));
            if (items.length === 0) return null;
            return [
              <SectionHeader key={g.title}>{`${g.title} · ${items.length}`}</SectionHeader>,
              ...items.map((t) => <TaskRow key={t.id} task={t} todayKey={todayKey} />),
            ];
          })}
        </>
      ) : null}

      {data?.past.length ? <SectionHeader>Past cycles</SectionHeader> : null}
      {data?.past.map((p) => (
        <Row key={p.id} title={p.name} detail={`${p.completed_count ?? 0} done · ${p.carried_over_count ?? 0} carried over`} />
      ))}
    </Screen>
  );
}

export default function CycleScreen() {
  return (
    <WorkspaceGate>
      <CycleView />
    </WorkspaceGate>
  );
}
