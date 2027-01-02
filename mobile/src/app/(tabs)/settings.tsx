import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { listMyInvites } from '@/api/workspaces';
import { Body, Button, Card, ErrorBanner, Row, Screen, SectionHeader, Title, Toggle } from '@/components/ui';
import { cancelFocusWarning, isPushRegistered, registerForPush, unregisterPush } from '@/lib/notify';
import { confirm } from '@/lib/confirm';
import { ROLE_LABELS } from '@/core/members';
import { tourDetail } from '@/core/tour';
import { radius, space, useColors } from '@/lib/theme';
import { useTour } from '@/lib/tour';
import { useData } from '@/lib/use-data';
import { getSyncStatus, syncNow, useSyncStatus } from '@/offline';
import { useAuth, useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

/** Both stores ask for a privacy policy link; shown here once the build has one. */
const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL;

export default function Settings() {
  const c = useColors();
  const userId = useUserId();
  const { signOut: leave } = useAuth();
  const { pending } = useSyncStatus();
  const tour = useTour(userId);
  const { profile, memberships, activeWorkspaceId, switchWorkspace } = useWorkspace();
  const [pushOn, setPushOn] = useState(isPushRegistered());
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const { data: invites } = useData(`invites:${userId}`, listMyInvites, { remote: true });

  const togglePush = async (next: boolean) => {
    setPushBusy(true);
    setPushNote(null);
    if (next) {
      const res = await registerForPush();
      setPushOn(res.ok);
      if (!res.ok) setPushNote(res.reason);
    } else {
      await unregisterPush();
      setPushOn(false);
    }
    setPushBusy(false);
  };

  const signOut = async () => {
    setSigningOut(true);
    if (pending) await syncNow();
    const unsent = getSyncStatus().pending;
    if (unsent) {
      const changes = unsent === 1 ? '1 change' : `${unsent} changes`;
      const sure = await confirm('Sign out and lose changes?', `${changes} on this phone couldn't be uploaded yet.`, 'Sign out anyway');
      if (!sure) {
        setSigningOut(false);
        return;
      }
    }
    await unregisterPush();
    await cancelFocusWarning();
    await leave();
  };

  return (
    <Screen>
      <Title subtitle={profile?.email ?? undefined}>{profile?.full_name || 'Your account'}</Title>

      <Row icon="help" title="How to use SprintRoom" detail={tourDetail(tour)} onPress={() => router.push('/tour')} />
      <Row icon="alarm" title="Alarms" detail="Wake up, be on time" onPress={() => router.push({ pathname: '/focus', params: { view: 'alarms' } })} />
      <Row icon="friends" title="Friends" detail="Keep each other accountable" onPress={() => router.push('/friends')} />
      {activeWorkspaceId ? (
        <>
          <Row icon="team" title="Team pulse" detail="Who is focusing, blocked or overdue" onPress={() => router.push('/team')} />
          <Row icon="cycle" title="Cycle" detail="This week's commitment" onPress={() => router.push('/cycle')} />
          <Row icon="rhythm" title="Rhythms" detail="Habits, streaks and reminders" onPress={() => router.push('/rhythms')} />
          <Row icon="money" title="Finances" detail="Income and expenses" onPress={() => router.push('/finances')} />
          <Row icon="people" title="Members" detail="Invite people, change roles" onPress={() => router.push('/workspace/members')} />
        </>
      ) : null}
      <Row icon="invite" title="Invites" detail="Workspaces you were invited to" badge={invites?.length} onPress={() => router.push('/invites')} />
      <Row icon="sync" title="Sync" detail={pending ? `${pending} waiting to upload` : 'Everything is on this phone and backed up'} onPress={() => router.push('/sync')} />
      <Row icon="account" title="Your account" detail="Name, password, delete account" onPress={() => router.push('/account')} />

      <SectionHeader>Workspace</SectionHeader>
      <Card style={{ padding: 0 }}>
        {memberships.map((m, i) => {
          const active = m.workspaceId === activeWorkspaceId;
          return (
            <Pressable
              key={m.workspaceId}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${m.name}, ${ROLE_LABELS[m.role] ?? m.role}`}
              onPress={() => switchWorkspace(m.workspaceId)}
              style={({ pressed }) => [
                styles.workspace,
                i > 0 && { borderTopWidth: 1, borderTopColor: c.line },
                { opacity: pressed ? 0.7 : 1 },
              ]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: active ? '700' : '500', fontSize: 16 }}>{m.name}</Text>
                <Text style={{ color: c.textMuted, fontSize: 14 }}>{ROLE_LABELS[m.role] ?? m.role}</Text>
              </View>
              <View style={[styles.radio, { borderColor: active ? c.primary : c.textMuted }]}>
                {active ? <View style={[styles.radioDot, { backgroundColor: c.primary }]} /> : null}
              </View>
            </Pressable>
          );
        })}
      </Card>

      <Button label="New workspace" variant="secondary" onPress={() => router.push('/workspace/new')} style={{ marginTop: space.sm }} />

      <SectionHeader>Notifications</SectionHeader>
      <Card>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <Body style={{ fontWeight: '600' }}>Inbox push</Body>
            <Body muted>Assignments, comments and blockers, sent to this phone.</Body>
          </View>
          <Toggle value={pushOn} onValueChange={togglePush} disabled={pushBusy} accessibilityLabel="Inbox push notifications" />
        </View>
        <ErrorBanner message={pushNote} />
      </Card>

      {PRIVACY_URL ? (
        <Button label="Privacy policy" variant="ghost" onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)} />
      ) : null}
      <Button label="Sign out" variant="danger" onPress={signOut} loading={signingOut} style={{ marginTop: space.xl }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  workspace: { flexDirection: 'row', alignItems: 'center', padding: space.lg, gap: space.md },
  radio: { width: 22, height: 22, borderRadius: radius.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.sm },
});
