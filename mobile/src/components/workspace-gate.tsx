import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { InviteList } from '@/components/invite-list';
import { Body, Button, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { space } from '@/lib/theme';
import { useWorkspace } from '@/providers/workspace';

/** Renders children only once an active workspace is known; otherwise helps the user get one. */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { activeWorkspaceId, isLoading, error, reload } = useWorkspace();
  if (isLoading && !activeWorkspaceId) {
    return (
      <Screen scroll={false}>
        <Loading />
      </Screen>
    );
  }
  if (!activeWorkspaceId) {
    return (
      <Screen>
        <Title subtitle="A workspace holds your projects, tasks and team.">Set up your workspace</Title>
        <ErrorBanner message={error} />
        <InviteList />
        <Body muted style={{ marginBottom: space.md }}>
          Start your own, or ask a teammate to invite the email you signed up with.
        </Body>
        <Button label="Create a workspace" onPress={() => router.push('/workspace/new')} />
        <Button label="Refresh" variant="ghost" onPress={() => void reload()} loading={isLoading} style={{ marginTop: space.sm }} />
      </Screen>
    );
  }
  return <>{children}</>;
}
