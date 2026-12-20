import type { ReactNode } from 'react';

import { Button, Empty, ErrorBanner, Loading, Screen } from '@/components/ui';
import { useWorkspace } from '@/providers/workspace';

/** Renders children only once an active workspace is known. */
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
        <ErrorBanner message={error} />
        <Empty
          title="No workspace yet"
          body="Create a workspace or accept an invite on the SprintRoom website, then tap Refresh."
        />
        <Button label="Refresh" variant="secondary" onPress={() => void reload()} loading={isLoading} />
      </Screen>
    );
  }
  return <>{children}</>;
}
