import { BlurView } from 'expo-blur';
import { SymbolView } from 'expo-symbols';
import type { ComponentProps, ComponentRef, RefObject } from 'react';
import { Platform, StyleSheet, useColorScheme, View, type StyleProp, type ViewStyle } from 'react-native';

import { useColors } from '@/lib/theme';

/** The soft wash of colour every screen sits on. It stays still while the page scrolls. */
export function Aurora() {
  const c = useColors();
  const [a, b, d, e] = c.aurora;
  const pool = (at: string, rgba: string, size: string) =>
    `radial-gradient(circle at ${at}, rgba(${rgba}) 0%, rgba(${rgba.replace(/[\d.]+$/, '0')}) ${size})`;
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: c.background,
          backgroundImage: [
            pool('0% 4%', a, '52%'),
            pool('104% 24%', b, '48%'),
            pool('-6% 70%', d, '50%'),
            pool('100% 98%', e, '46%'),
          ].join(', '),
        },
      ]}
    />
  );
}

/** Older Androids can't blur what is behind a view, so there the pane is nearly solid instead. */
const CAN_BLUR = Platform.OS !== 'android' || Number(Platform.Version) >= 31;

/** Really frosted glass, for the few bars that page content slides under. */
export function Frost({ target, style }: { target: RefObject<ComponentRef<typeof View> | null>; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const scheme = useColorScheme();
  if (!CAN_BLUR) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.barSolid }, style]} />;
  return (
    <BlurView
      pointerEvents="none"
      blurTarget={target}
      blurMethod="dimezisBlurViewSdk31Plus"
      intensity={60}
      tint={scheme === 'dark' ? 'dark' : 'light'}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bar }]} />
    </BlurView>
  );
}

const ICONS = {
  day: { ios: 'checklist', android: 'checklist', web: 'checklist' },
  projects: { ios: 'folder', android: 'folder', web: 'folder' },
  focus: { ios: 'timer', android: 'timer', web: 'timer' },
  inbox: { ios: 'tray', android: 'inbox', web: 'inbox' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  alarm: { ios: 'alarm', android: 'alarm', web: 'alarm' },
  team: { ios: 'waveform.path.ecg', android: 'monitoring', web: 'monitoring' },
  cycle: { ios: 'arrow.triangle.2.circlepath', android: 'cycle', web: 'cycle' },
  rhythm: { ios: 'flame', android: 'local_fire_department', web: 'local_fire_department' },
  friends: { ios: 'heart', android: 'handshake', web: 'handshake' },
  money: { ios: 'banknote', android: 'payments', web: 'payments' },
  people: { ios: 'person.2', android: 'group', web: 'group' },
  invite: { ios: 'envelope', android: 'mail', web: 'mail' },
  sync: { ios: 'arrow.clockwise.icloud', android: 'cloud_sync', web: 'cloud_sync' },
  help: { ios: 'questionmark.circle', android: 'help', web: 'help' },
  account: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  next: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  rain: { ios: 'cloud.rain', android: 'rainy', web: 'rainy' },
  ocean: { ios: 'water.waves', android: 'waves', web: 'waves' },
  stream: { ios: 'drop', android: 'water_drop', web: 'water_drop' },
  forest: { ios: 'tree', android: 'forest', web: 'forest' },
  fire: { ios: 'flame', android: 'fireplace', web: 'fireplace' },
  clock: { ios: 'clock', android: 'schedule', web: 'schedule' },
  brown: { ios: 'waveform', android: 'graphic_eq', web: 'graphic_eq' },
  off: { ios: 'speaker.slash', android: 'volume_off', web: 'volume_off' },
} satisfies Record<string, ComponentProps<typeof SymbolView>['name']>;

export type IconName = keyof typeof ICONS;

/** Decoration only: whatever holds it carries the words. */
export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />;
}
