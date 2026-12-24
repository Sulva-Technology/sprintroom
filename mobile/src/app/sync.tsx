import { View } from 'react-native';

import { Body, Button, Card, Row, Screen, SectionHeader } from '@/components/ui';
import { describeSync } from '@/core/online';
import { timeAgo } from '@/core/pulse';
import { space } from '@/lib/theme';
import { useNow } from '@/lib/use-now';
import { local, pendingChanges, syncNow, useSyncStatus } from '@/offline';

/** What hasn't reached the server yet, and what it refused. */
export default function Sync() {
  const status = useSyncStatus();
  const now = useNow(30_000);
  const message = describeSync(status);
  const waiting = pendingChanges();

  return (
    <Screen edges={[]}>
      <Card>
        <Body style={{ fontWeight: '700' }}>{message?.text ?? (status.pending ? 'Uploading your changes' : 'Everything is up to date')}</Body>
        <Body muted>{status.syncedAt && now ? `Last synced ${timeAgo(status.syncedAt, now)}` : 'Not synced yet'}</Body>
        <Button label="Sync now" variant="secondary" onPress={() => void syncNow()} loading={status.syncing} style={{ marginTop: space.md }} />
      </Card>

      {status.issues.length ? <SectionHeader>Couldn&apos;t be saved</SectionHeader> : null}
      {status.issues.map((i) => (
        <Card key={i.id} style={{ marginBottom: space.sm }}>
          <Body style={{ fontWeight: '600' }}>{i.label}</Body>
          <Body muted>{i.message}</Body>
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
            <Button label="Discard" variant="secondary" onPress={() => local().dismissIssue(i.id)} style={{ flex: 1 }} />
            <Button label="Try again" onPress={() => local().retryIssue(i.id)} style={{ flex: 1 }} />
          </View>
        </Card>
      ))}

      {waiting.length ? <SectionHeader>{`Waiting to upload · ${waiting.length}`}</SectionHeader> : null}
      {waiting.map((op) => (
        <Row key={op.seq} title={op.label} detail={now ? timeAgo(op.at, now) : undefined} />
      ))}
    </Screen>
  );
}
