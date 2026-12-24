import { isAdmin } from '@/core/members';
import { explainOnlineError } from '@/core/online';
import { canEdit, type WorkspaceRole } from '@/core/workspace';
import { local, me } from '@/offline';

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
export const done: Result = { ok: true, data: undefined };
export const fail = (error: string): Result<never> => ({ ok: false, error });
/** For calls only the server can answer. */
export const failOnline = (message: string): Result<never> => fail(explainOnlineError(message));

/**
 * The role rules RLS will apply, checked before a change is queued so the user
 * hears "no" now and not when the phone next has signal. RLS still decides.
 */
export function myRole(workspaceId: string | null | undefined): WorkspaceRole | undefined {
  return workspaceId
    ? local().where<{ role: WorkspaceRole }>('workspace_members', { workspace_id: workspaceId, user_id: me() })[0]?.role
    : undefined;
}

export const mayEdit = (workspaceId: string | null | undefined) => canEdit(myRole(workspaceId));
export const mayAdmin = (workspaceId: string | null | undefined) => isAdmin(myRole(workspaceId));

export const VIEW_ONLY = 'You have view-only access in this workspace.';

/** Newest first by an ISO timestamp column. */
export function newestFirst<T extends Record<string, unknown>>(rows: T[], column: keyof T): T[] {
  return [...rows].sort((a, b) => Date.parse(String(b[column])) - Date.parse(String(a[column])));
}
export function oldestFirst<T extends Record<string, unknown>>(rows: T[], column: keyof T): T[] {
  return newestFirst(rows, column).reverse();
}
