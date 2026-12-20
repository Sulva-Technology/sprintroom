import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Body, Button, Card, ErrorBanner, Screen, SectionHeader, Title } from '@/components/ui';
import { cancelFocusAlarms, isPushRegistered, registerForPush, unregisterPush } from '@/lib/notify';
import { supabase } from '@/lib/supabase';
import { radius, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');

const ROLE_LABELS: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' };

export default function Settings() {
  const c = useColors();
  const userId = useUserId();
  const { profile, memberships, activeWorkspaceId, switchWorkspace } = useWorkspace();
  const [pushOn, setPushOn] = useState(isPushRegistered());
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const togglePush = async (next: boolean) => {
    setPushBusy(true);
    setPushNote(null);
    if (next) {
      const res = await registerForPush(userId);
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
    await unregisterPush();
    await cancelFocusAlarms();
    await supabase.auth.signOut();
  };

  return (
    <Screen>
      <Title subtitle={profile?.email ?? undefined}>{profile?.full_name || 'Your account'}</Title>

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
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                { opacity: pressed ? 0.7 : 1 },
              ]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: active ? '700' : '500', fontSize: 16 }}>{m.name}</Text>
                <Text style={{ color: c.textMuted, fontSize: 13 }}>{ROLE_LABELS[m.role] ?? m.role}</Text>
              </View>
              <View style={[styles.radio, { borderColor: active ? c.primary : c.border }]}>
                {active ? <View style={[styles.radioDot, { backgroundColor: c.primary }]} /> : null}
              </View>
            </Pressable>
          );
        })}
      </Card>

      <SectionHeader>Notifications</SectionHeader>
      <Card>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <Body style={{ fontWeight: '600' }}>Inbox push</Body>
            <Body muted>Assignments, comments and blockers, sent to this phone.</Body>
          </View>
          <Switch value={pushOn} onValueChange={togglePush} disabled={pushBusy} accessibilityLabel="Inbox push notifications" />
        </View>
        <ErrorBanner message={pushNote} />
        <Body muted style={{ fontSize: 13 }}>
          Focus timer alarms are always on while a session runs.
        </Body>
      </Card>

      {SITE_URL ? (
        <>
          <SectionHeader>More</SectionHeader>
          <Button
            label="Open SprintRoom on the web"
            variant="secondary"
            onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/dashboard`)}
            accessibilityHint="Projects, rhythms, cycles and settings live on the website"
          />
        </>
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
