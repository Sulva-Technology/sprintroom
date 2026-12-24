import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { deviceTimeZone } from '@/core/tasks';
import { pickActiveWorkspaceId, type WorkspaceRole } from '@/core/workspace';
import { supabase } from '@/lib/supabase';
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

type LoadedWorkspaces = { memberships: Membership[]; profile: Profile | null; error: string | null };

/** Memberships oldest-first (the fallback order the web uses) plus the profile. */
async function loadWorkspaces(uid: string): Promise<LoadedWorkspaces> {
  const [membersRes, profileRes] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('workspace_id, role, created_at, workspaces(name)')
      .eq('user_id', uid)
      .order('created_at', { ascending: true }),
    supabase.from('profiles').select('id, full_name, email, avatar_url, timezone').eq('id', uid).maybeSingle(),
  ]);
  // Keep the profile's timezone current from the phone (the web does the same
  // from the browser). Without it "today" is worked out in UTC.
  let profile = (profileRes.data as Profile | null) ?? null;
  const timezone = deviceTimeZone();
  if (profile && profile.timezone !== timezone) {
    const { error } = await supabase.from('profiles').update({ timezone }).eq('id', uid);
    if (!error) profile = { ...profile, timezone };
  }
  return {
    error: membersRes.error?.message ?? null,
    memberships: (membersRes.data ?? []).map((m) => {
      const ws = m.workspaces as unknown as { name: string } | { name: string }[] | null;
      const name = Array.isArray(ws) ? ws[0]?.name : ws?.name;
      return { workspaceId: m.workspace_id as string, name: name ?? 'Workspace', role: m.role as WorkspaceRole };
    }),
    profile,
  };
}

const WorkspaceContext = createContext<WorkspaceState | null>(null);

/**
 * The phone's equivalent of resolveActiveWorkspaceId(): every screen reads the
 * active workspace from here instead of picking its own. Memberships are
 * ordered by workspace_members.created_at so the fallback matches the web.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [storedId, setStoredId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const [profile, setProfile] = useState<Profile | null>(null);
  // Which user the loaded data belongs to: loading is "not yet loaded for this user".
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  const apply = useCallback((uid: string, loaded: LoadedWorkspaces) => {
    setError(loaded.error);
    setMemberships(loaded.memberships);
    setProfile(loaded.profile);
    setLoadedFor(uid);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void loadWorkspaces(userId).then((loaded) => {
      if (!cancelled) apply(userId, loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, apply]);

  const reload = useCallback(async () => {
    if (!userId) return;
    setReloading(true);
    apply(userId, await loadWorkspaces(userId));
    setReloading(false);
  }, [userId, apply]);

  const signedInData = Boolean(userId) && loadedFor === userId;
  const isLoading = (Boolean(userId) && !signedInData) || reloading;

  const switchWorkspace = useCallback((id: string) => {
    localStorage.setItem(STORAGE_KEY, id);
    setStoredId(id);
  }, []);

  const value = useMemo<WorkspaceState>(() => {
    // Never show the previous account's workspaces after a sign-out / sign-in.
    const visible = signedInData ? memberships : [];
    const activeWorkspaceId = pickActiveWorkspaceId(
      storedId,
      visible.map((m) => m.workspaceId),
    );
    return {
      memberships: visible,
      activeWorkspaceId,
      activeWorkspace: visible.find((m) => m.workspaceId === activeWorkspaceId),
      profile: signedInData ? profile : null,
      isLoading,
      error,
      switchWorkspace,
      reload,
    };
  }, [signedInData, memberships, storedId, profile, isLoading, error, switchWorkspace, reload]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
