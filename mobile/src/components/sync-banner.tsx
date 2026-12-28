import { router } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { describeSync } from '@/core/online';
import { glass, radius, space, useColors } from '@/lib/theme';
import { useSyncStatus } from '@/offline';

/** At the top of every screen, only when there is something to know. Opens the sync screen. */
export function SyncBanner() {
  const c = useColors();
  const message = describeSync(useSyncStatus());
  if (!message) return null;
  const alert = message.tone === 'alert';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/sync')}
      style={[styles.bar, glass(c), alert ? { backgroundColor: c.dangerSoft } : null]}>
      <Text style={{ color: alert ? c.danger : c.textMuted, fontSize: 14, fontWeight: '600' }}>{message.text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.md, marginBottom: space.md },
});
