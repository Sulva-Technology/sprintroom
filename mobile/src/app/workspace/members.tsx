import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, Share, View } from 'react-native';

import { listMembers, type Member } from '@/api/tasks';
import {
  cancelInvite,
  deleteWorkspace,
  inviteMember,
  listPendingInvites,
  removeMember,
  renameWorkspace,
  updateMemberRole,
} from '@/api/workspaces';
import { Body, Button, Card, Chip, ChipRow, ErrorBanner, Field, Loading, Row, Screen, SectionHeader } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import { ASSIGNABLE_ROLES, canChangeRole, canLeaveWorkspace, canRemoveMember, INVITE_ROLES, isAdmin, ROLE_LABELS } from '@/core/members';
import type { WorkspaceRole } from '@/core/workspace';
import { confirm } from '@/lib/confirm';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

function Members() {
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspace, reload: reloadWorkspaces } = useWorkspace();
  const workspaceId = activeWorkspace!.workspaceId;
  const workspaceName = activeWorkspace!.name;
  const myRole = activeWorkspace!.role;
  const admin = isAdmin(myRole);
  const [openId, setOpenId] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('member');
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const { data, error: loadError, refreshing, reload } = useData(
    `members:${workspaceId}`,
    async () => {
      const [members, invites] = await Promise.all([listMembers(workspaceId), listPendingInvites(workspaceId)]);
      if (!members.ok) return members;
      if (!invites.ok) return invites;
      return { ok: true as const, data: { members: members.data, invites: invites.data } };
    },
    [{ table: 'workspace_members', filter: `workspace_id=eq.${workspaceId}` }],
  );

  if (!data) return loadError ? <Screen edges={[]}><ErrorBanner message={loadError} /></Screen> : <Loading />;
  const { members, invites } = data;
  const ownerCount = members.filter((m) => m.role === 'owner').length;

  const tellThem = (address: string) =>
    Share.share({
      message: `Join "${workspaceName}" on SprintRoom. Install the app and sign up with ${address}, and you'll be added automatically. Already have an account? Open More, then Invites.`,
    }).catch(() => undefined);

  const invite = async () => {
    const address = email.trim().toLowerCase();
    const res = await run('invite', () => inviteMember(workspaceId, address, inviteRole, members.map((m) => m.email), userId));
    if (!res.ok) return;
    setEmail('');
    void reload();
    void tellThem(address);
  };

  const changeRole = async (m: Member, role: WorkspaceRole) => {
    if ((await run(m.id, () => updateMemberRole(workspaceId, m.id, role))).ok) void reload();
  };

  const remove = async (m: Member) => {
    if (!(await confirm(`Remove ${m.name}?`, 'They lose access to this workspace. Their tasks stay.', 'Remove'))) return;
    if ((await run(m.id, () => removeMember(workspaceId, m.id))).ok) void reload();
  };

  const leave = async () => {
    if (!(await confirm(`Leave ${workspaceName}?`, 'You will need a new invite to come back.', 'Leave'))) return;
    if (!(await run('leave', () => removeMember(workspaceId, userId))).ok) return;
    router.dismissTo('/');
    void reloadWorkspaces();
  };

  const destroy = async () => {
    const sure = await confirm(
      `Delete ${workspaceName}?`,
      'Every project, task, comment and finance entry in it is deleted for everyone. This cannot be undone.',
      'Delete workspace',
    );
    if (!sure || !(await run('delete', () => deleteWorkspace(workspaceId))).ok) return;
    router.dismissTo('/');
    void reloadWorkspaces();
  };

  const rename = async () => {
    if (!(await run('rename', () => renameWorkspace(workspaceId, nameDraft ?? ''))).ok) return;
    await reloadWorkspaces();
    setNameDraft(null);
  };

  return (
    <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <ErrorBanner message={error} />

      {admin ? (
        <>
          <Field label="Workspace name" value={nameDraft ?? workspaceName} onChangeText={setNameDraft} maxLength={100} />
          {nameDraft !== null && nameDraft.trim() !== workspaceName ? (
            <Button label="Save name" onPress={rename} loading={busy === 'rename'} disabled={!nameDraft.trim()} />
          ) : null}

          <SectionHeader>Invite someone</SectionHeader>
          <Card>
            <Field
              label="Their email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="teammate@company.com"
            />
            <ChipRow>
              {INVITE_ROLES.map((r) => (
                <Chip key={r} label={ROLE_LABELS[r]} selected={inviteRole === r} onPress={() => setInviteRole(r)} />
              ))}
            </ChipRow>
            <Button label="Invite" onPress={invite} loading={busy === 'invite'} disabled={!email.trim()} style={{ marginTop: space.md }} />
          </Card>
        </>
      ) : null}

      <SectionHeader>{`Members · ${members.length}`}</SectionHeader>
      {members.map((m) => {
        const role = m.role as WorkspaceRole;
        const isSelf = m.id === userId;
        const roles = ASSIGNABLE_ROLES.filter((r) => r === role || canChangeRole(myRole, role, r, isSelf));
        const manageable = roles.length > 1 || canRemoveMember(myRole, role, isSelf);
        return (
          <View key={m.id}>
            <Row
              title={isSelf ? `${m.name} (you)` : m.name}
              detail={[ROLE_LABELS[role], m.email !== m.name ? m.email : null].filter(Boolean).join(' · ')}
              onPress={manageable ? () => setOpenId(openId === m.id ? null : m.id) : undefined}
            />
            {openId === m.id && manageable ? (
              <Card style={{ marginBottom: space.sm }}>
                <ChipRow>
                  {roles.map((r) => (
                    <Chip key={r} label={ROLE_LABELS[r]} selected={role === r} onPress={r === role ? undefined : () => void changeRole(m, r)} />
                  ))}
                </ChipRow>
                {canRemoveMember(myRole, role, isSelf) ? (
                  <Button label="Remove from workspace" variant="danger" onPress={() => void remove(m)} loading={busy === m.id} style={{ marginTop: space.md }} />
                ) : null}
              </Card>
            ) : null}
          </View>
        );
      })}

      {invites.length > 0 ? <SectionHeader>{`Waiting to join · ${invites.length}`}</SectionHeader> : null}
      {invites.map((i) => (
        <Card key={i.id} style={{ marginBottom: space.sm }}>
          <Body style={{ fontWeight: '600' }}>{i.email}</Body>
          <Body muted>{ROLE_LABELS[i.role]}</Body>
          {admin ? (
            <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
              <Button
                label="Cancel invite"
                variant="secondary"
                loading={busy === i.id}
                onPress={async () => {
                  if ((await run(i.id, () => cancelInvite(i.id))).ok) void reload();
                }}
                style={{ flex: 1 }}
              />
              <Button label="Tell them" onPress={() => void tellThem(i.email)} style={{ flex: 1 }} />
            </View>
          ) : null}
        </Card>
      ))}

      {canLeaveWorkspace(myRole, ownerCount) ? (
        <Button label="Leave workspace" variant="ghost" onPress={leave} loading={busy === 'leave'} style={{ marginTop: space.xl }} />
      ) : null}
      {myRole === 'owner' ? (
        <Button label="Delete workspace" variant="danger" onPress={destroy} loading={busy === 'delete'} style={{ marginTop: space.md }} />
      ) : null}
    </Screen>
  );
}

export default function MembersScreen() {
  return (
    <WorkspaceGate>
      <Members />
    </WorkspaceGate>
  );
}
