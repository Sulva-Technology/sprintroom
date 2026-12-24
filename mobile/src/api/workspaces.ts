/**
 * Workspaces, members and invites: app/actions/{workspaces,members,invites,team}.ts
 * on the web. These decide who can see what, so they run on the server and need
 * a connection; afterwards the phone's copy is refreshed to match.
 */
import { isEmail, normalizeEmail } from '@/core/auth';
import { workspaceInitial, type WorkspaceRole } from '@/core/workspace';
import { db } from '@/lib/supabase';
import { syncNow } from '@/offline';

import { done, fail, failOnline, type Result } from './result';

/** The server's answer is in; bring the phone's copy up to date before the screen moves on. */
async function refreshed<T>(result: Result<T>): Promise<Result<T>> {
  if (result.ok) await syncNow();
  return result;
}

export async function createWorkspace(name: string, userId: string): Promise<Result<string>> {
  const trimmed = name.trim();
  if (!trimmed) return fail('Name is required');
  // The on_workspace_created trigger makes the caller its owner.
  const { data, error } = await db
    .from('workspaces')
    .insert({ name: trimmed, initial: workspaceInitial(trimmed), created_by: userId })
    .select('id')
    .single();
  if (error) return failOnline(error.message);
  // Not fatal: quick add recreates General if it is missing.
  await db.from('projects').insert({
    workspace_id: data.id,
    name: 'General',
    description: 'Default project for this workspace',
    created_by: userId,
  });
  return refreshed({ ok: true, data: data.id as string });
}

export async function renameWorkspace(id: string, name: string): Promise<Result> {
  const trimmed = name.trim();
  if (!trimmed) return fail('Name is required');
  const { data, error } = await db
    .from('workspaces')
    .update({ name: trimmed, initial: workspaceInitial(trimmed) })
    .eq('id', id)
    .select('id');
  if (error) return failOnline(error.message);
  return data?.length ? refreshed(done) : fail('Only workspace admins can rename it');
}

export async function deleteWorkspace(id: string): Promise<Result> {
  const { data, error } = await db.from('workspaces').delete().eq('id', id).select('id');
  if (error) return failOnline(error.message);
  return data?.length ? refreshed(done) : fail('Only a workspace owner can delete it');
}

export async function updateMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): Promise<Result> {
  const { data, error } = await db
    .from('workspace_members')
    .update({ role })
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .select('user_id');
  // The trigger explains itself, e.g. "A workspace must keep at least one owner".
  if (error) return failOnline(error.message);
  return data?.length ? refreshed(done) : fail('You do not have permission to change this role');
}

/** Removes someone else, or the caller themselves when leaving. */
export async function removeMember(workspaceId: string, userId: string): Promise<Result> {
  const { data, error } = await db
    .from('workspace_members')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .select('user_id');
  if (error) return failOnline(error.message);
  return data?.length ? refreshed(done) : fail('You do not have permission to do that');
}

export type SentInvite = { id: string; email: string; role: WorkspaceRole; created_at: string };

export async function listPendingInvites(workspaceId: string): Promise<Result<SentInvite[]>> {
  const { data, error } = await db
    .from('workspace_invites')
    .select('id, email, role, created_at')
    .eq('workspace_id', workspaceId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  if (error) return failOnline(error.message);
  return { ok: true, data: (data ?? []) as SentInvite[] };
}

/**
 * Creates the invite. New people who sign up with this email join
 * automatically; existing users see it under Invites. The caller tells them
 * about it with the phone's share sheet, so no email service is involved.
 */
export async function inviteMember(
  workspaceId: string,
  email: string,
  role: WorkspaceRole,
  memberEmails: string[],
  inviterId: string,
): Promise<Result> {
  const address = normalizeEmail(email);
  if (!isEmail(address)) return fail('Enter a valid email address');
  if (memberEmails.some((m) => normalizeEmail(m) === address)) return fail('They are already in this workspace');

  const { error } = await db
    .from('workspace_invites')
    .insert({ workspace_id: workspaceId, email: address, role, inviter_id: inviterId, created_by: inviterId });
  if (!error) return done;
  if (error.code !== '23505') return failOnline(error.message);

  // One row per workspace + email. If it was answered before (declined, or the
  // person has since left), open it again instead of refusing forever.
  const { data, error: reopenError } = await db
    .from('workspace_invites')
    .update({ status: 'pending', responded_at: null, role, inviter_id: inviterId })
    .eq('workspace_id', workspaceId)
    .eq('email', address)
    .neq('status', 'pending')
    .select('id');
  if (reopenError) return failOnline(reopenError.message);
  return data?.length ? done : fail('They already have a pending invite');
}

export async function cancelInvite(id: string): Promise<Result> {
  const { data, error } = await db.from('workspace_invites').delete().eq('id', id).select('id');
  if (error) return failOnline(error.message);
  return data?.length ? done : fail('Only workspace admins can cancel invites');
}

export type ReceivedInvite = { id: string; workspace_name: string; role: WorkspaceRole; inviter: string | null };

export async function listMyInvites(): Promise<Result<ReceivedInvite[]>> {
  const { data, error } = await db.rpc('get_my_workspace_invites');
  if (error) return failOnline(error.message);
  const rows = (data ?? []) as {
    invite_id: string;
    workspace_name: string;
    role: WorkspaceRole;
    status: string;
    inviter_name: string | null;
    inviter_email: string | null;
  }[];
  return {
    ok: true,
    data: rows
      .filter((r) => r.status === 'pending')
      .map((r) => ({
        id: r.invite_id,
        workspace_name: r.workspace_name,
        role: r.role,
        inviter: r.inviter_name || r.inviter_email,
      })),
  };
}

/** Returns the joined workspace's id. */
export async function acceptInvite(id: string): Promise<Result<string>> {
  const { data, error } = await db.rpc('accept_workspace_invite', { invite_id_input: id });
  return error ? failOnline(error.message) : refreshed({ ok: true, data: data as string });
}

export async function declineInvite(id: string): Promise<Result> {
  const { error } = await db.rpc('decline_workspace_invite', { invite_id_input: id });
  return error ? failOnline(error.message) : done;
}
