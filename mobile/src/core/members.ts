/**
 * Who may manage whom. Mirrors lib/team/member-permissions.ts and
 * lib/projects/permissions.ts on the web. RLS and the
 * enforce_workspace_role_rules trigger are the real enforcement; these decide
 * which controls to show.
 */
import type { WorkspaceRole } from './workspace';

type Role = WorkspaceRole | null | undefined;

export const ASSIGNABLE_ROLES: WorkspaceRole[] = ['owner', 'admin', 'member', 'viewer'];
/** An invite can't hand out ownership; promote the person once they have joined. */
export const INVITE_ROLES: WorkspaceRole[] = ['member', 'admin', 'viewer'];

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

export const isAdmin = (role: Role) => role === 'owner' || role === 'admin';

export function canChangeRole(actor: Role, target: WorkspaceRole, next: WorkspaceRole, isSelf: boolean): boolean {
  if (isSelf) return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target !== 'owner' && next !== 'owner';
  return false;
}

export function canRemoveMember(actor: Role, target: WorkspaceRole, isSelf: boolean): boolean {
  if (isSelf) return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target !== 'owner';
  return false;
}

export function canLeaveWorkspace(role: WorkspaceRole, ownerCount: number): boolean {
  return role !== 'owner' || ownerCount > 1;
}

export function canEditProject(role: Role, createdBy: string | null, userId: string): boolean {
  return isAdmin(role) || (createdBy !== null && createdBy === userId);
}
