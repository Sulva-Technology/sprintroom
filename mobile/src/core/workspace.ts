/**
 * Mirror of `pickActiveWorkspaceId` in the web app
 * (lib/workspace/active-workspace.ts). Same rule on both clients:
 *
 *  - the stored choice wins only if the user is still a member of it;
 *  - otherwise fall back to the OLDEST membership (callers must pass
 *    memberships ordered by workspace_members.created_at ascending).
 *
 * The web keeps the choice in an httpOnly cookie; the phone keeps it in local
 * storage. The rule that resolves it is identical, so a user who never switches
 * sees the same workspace on both.
 */
export function pickActiveWorkspaceId(
  storedId: string | undefined | null,
  orderedMembershipIds: string[],
): string | undefined {
  if (storedId && orderedMembershipIds.includes(storedId)) {
    return storedId;
  }
  return orderedMembershipIds[0];
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

/** Viewers are read-only (RLS `is_workspace_editor`), so hide write controls. */
export function canEdit(role: WorkspaceRole | string | undefined | null): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

/** The 1-2 letter badge the web stores in workspaces.initial. */
export function workspaceInitial(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'W';
  const letters = words.length > 1 ? Array.from(words[0])[0] + Array.from(words[1])[0] : Array.from(words[0])[0];
  return letters.toUpperCase();
}
