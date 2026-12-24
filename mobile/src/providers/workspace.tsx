import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { oldestFirst, type Result } from '@/api/result';
import { deviceTimeZone } from '@/core/tasks';
import { pickActiveWorkspaceId, type WorkspaceRole } from '@/core/workspace';
import { useData } from '@/lib/use-data';
import { local } from '@/offline';
import { useAuth } from '@/providers/auth';

const STORAGE_KEY = 'sprintroom.activeWorkspaceId';

export type Membership = { workspaceId: string; name: string; role: WorkspaceRole };

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  timezone: string | null;
};

type WorkspaceState = {
  memberships: Membership[];
  activeWorkspaceId: string | undefined;
  activeWorkspace: Membership | undefined;
  profile: Profile | null;
  isLoading: boolean;
  error: string | null;
  switchWorkspace: (id: string) => void;
  reload: () => Promise<void>;
};

type LoadedWorkspaces = { memberships: Membership[]; profile: Profile | null };

/** Memberships oldest-first (the fallback order the web uses) plus the profile. */
async function loadWorkspaces(uid: string): Promise<Result<LoadedWorkspaces>> {
  const rows = local().where<{ workspace_id: string; role: WorkspaceRole; created_at: string }>('workspace_members', { user_id: uid });
  return {
    ok: true,
    data: {
      profile: local().get<Profile>('profiles', uid) ?? null,
      memberships: oldestFirst(rows, 'created_at').map((m) => ({
        workspaceId: m.workspace_id,
        name: local().get<{ name: string }>('workspaces', m.workspace_id)?.name ?? 'Workspace',
        role: m.role,
      })),
    },
  };
}

const NONE: Membership[] = [];

const WorkspaceContext = createContext<WorkspaceState | null>(null);

/**
 * The phone's equivalent of resolveActiveWorkspaceId(): every screen reads the
 * active workspace from here instead of picking its own. Memberships are
 * ordered by workspace_members.created_at so the fallback matches the web.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [storedId, setStoredId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const { data, error, loading, refreshing, reload } = useData(userId ? `workspaces:${userId}` : null, () =>
    loadWorkspaces(userId as string),
  );
  const memberships = data?.memberships ?? NONE;
  const profile = data?.profile ?? null;

  // Keep the profile's timezone current from the phone (the web does the same
  // from the browser). Without it "today" is worked out in UTC.
  useEffect(() => {
    const timezone = deviceTimeZone();
    if (profile && profile.timezone !== timezone) local().update('profiles', profile.id, { timezone }, 'Your time zone');
  }, [profile]);

  const switchWorkspace = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id);
    setStoredId(id);
  }, []);

  const value = useMemo<WorkspaceState>(() => {
    const activeWorkspaceId = pickActiveWorkspaceId(
      storedId,
      memberships.map((m) => m.workspaceId),
    );
    return {
      memberships,
      activeWorkspaceId,
      activeWorkspace: memberships.find((m) => m.workspaceId === activeWorkspaceId),
      profile,
      isLoading: loading || refreshing,
      error,
      switchWorkspace,
      reload,
    };
  }, [memberships, storedId, profile, loading, refreshing, error, switchWorkspace, reload]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
