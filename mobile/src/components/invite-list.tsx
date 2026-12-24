import { View } from 'react-native';

import { acceptInvite, declineInvite, listMyInvites } from '@/api/workspaces';
import { Body, Button, Card, Empty, ErrorBanner, Loading } from '@/components/ui';
import { ROLE_LABELS } from '@/core/members';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

/** Invites waiting for the signed-in user. Shows nothing when there are none, unless `showEmpty`. */
export function InviteList({ showEmpty, onAccepted }: { showEmpty?: boolean; onAccepted?: () => void }) {
  const userId = useUserId();
  const { switchWorkspace, reload: reloadWorkspaces } = useWorkspace();
  const { data, error: loadError, reload } = useData(`invites:${userId}`, listMyInvites, { remote: true });
  const { busy, error, run } = useAction();

  const accept = async (id: string) => {
    const res = await run(id, () => acceptInvite(id));
    if (!res.ok) return;
    switchWorkspace(res.data);
    await reloadWorkspaces();
    void reload();
    onAccepted?.();
  };
  const decline = async (id: string) => {
    if ((await run(id, () => declineInvite(id))).ok) void reload();
  };

  if (!data) return loadError ? <ErrorBanner message={loadError} /> : showEmpty ? <Loading /> : null;
  if (data.length === 0) {
    return showEmpty ? <Empty title="No invites waiting" body="When a teammate invites your email, it shows up here." /> : null;
  }
  return (
    <View style={{ gap: space.md, marginBottom: space.lg }}>
      <ErrorBanner message={error} />
      {data.map((i) => (
        <Card key={i.id}>
          <Body style={{ fontWeight: '700', fontSize: 17 }}>{i.workspace_name}</Body>
          <Body muted>
            {i.inviter ? `${i.inviter} invited you` : 'You were invited'} as {ROLE_LABELS[i.role].toLowerCase()}
          </Body>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button label="Decline" variant="secondary" onPress={() => void decline(i.id)} disabled={busy !== null} style={{ flex: 1 }} />
            <Button label="Join" onPress={() => void accept(i.id)} loading={busy === i.id} disabled={busy !== null} style={{ flex: 1 }} />
          </View>
        </Card>
      ))}
    </View>
  );
}
