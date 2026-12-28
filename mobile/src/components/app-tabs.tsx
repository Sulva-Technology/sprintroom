import { BlurTargetView } from 'expo-blur';
import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Frost, Icon, type IconName } from '@/components/glass';
import { TabBarSpace } from '@/components/ui';
import { radius, space, useColors } from '@/lib/theme';

const TABS = [
  { name: 'index', href: '/', label: 'My Day', icon: 'day' },
  { name: 'projects', href: '/projects', label: 'Projects', icon: 'projects' },
  { name: 'focus', href: '/focus', label: 'Focus', icon: 'focus' },
  { name: 'inbox', href: '/inbox', label: 'Inbox', icon: 'inbox' },
  { name: 'settings', href: '/settings', label: 'More', icon: 'more' },
] as const;

const BAR_HEIGHT = 68;

function TabButton({ icon, label, badge = 0, isFocused, ref: _ref, ...props }: TabTriggerSlotProps & { icon: IconName; label: string; badge?: number }) {
  const c = useColors();
  const color = isFocused ? c.text : c.textMuted;
  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={badge ? `${label}, ${badge} unread` : label}
      style={[styles.tab, isFocused ? { backgroundColor: c.card, borderColor: c.border } : null]}>
      <Icon name={icon} size={24} color={isFocused ? c.primary : c.textMuted} />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.label, { color, fontWeight: isFocused ? '700' : '500' }]}>
        {label}
      </Text>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: c.ink }]}>
          <Text maxFontSizeMultiplier={1.2} style={[styles.badgeText, { color: c.inkText }]}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setOpen(true)), Keyboard.addListener('keyboardDidHide', () => setOpen(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return open;
}

/** The five tabs, on a floating pane of frosted glass that pages slide under. */
export function AppTabs({ unread }: { unread: number }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const pages = useRef<ComponentRef<typeof View>>(null);
  const typing = useKeyboardOpen();
  const bottom = Math.max(insets.bottom, space.md);
  return (
    <Tabs>
      <BlurTargetView ref={pages} style={styles.pages}>
        <TabBarSpace.Provider value={BAR_HEIGHT + bottom}>
          <TabSlot />
        </TabBarSpace.Provider>
      </BlurTargetView>
      <View style={[styles.bar, { bottom, borderColor: c.border, boxShadow: c.shadow, display: typing ? 'none' : 'flex' }]}>
        <Frost target={pages} style={{ borderRadius: radius.pill }} />
        {TABS.map((t) => (
          <TabTrigger key={t.name} name={t.name} asChild>
            <TabButton icon={t.icon} label={t.label} badge={t.name === 'inbox' ? unread : 0} />
          </TabTrigger>
        ))}
      </View>
      <TabList style={styles.routes}>
        {TABS.map((t) => (
          <TabTrigger key={t.name} name={t.name} href={t.href} />
        ))}
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pages: { flex: 1 },
  routes: { display: 'none' },
  bar: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    height: BAR_HEIGHT,
    flexDirection: 'row',
    padding: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: radius.pill, borderWidth: 1, borderColor: 'transparent' },
  label: { fontSize: 12 },
  badge: { position: 'absolute', top: 4, right: '18%', minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
});
