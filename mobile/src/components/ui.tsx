import { BlurTargetView } from 'expo-blur';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { cloneElement, createContext, useContext, useRef, useState, type ComponentRef, type ReactElement, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type RefreshControlProps,
  type StyleProp,
  type SwitchProps,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Aurora, Frost, Icon, type IconName } from '@/components/glass';
import { RingBar } from '@/components/ring-bar';
import { SyncBanner } from '@/components/sync-banner';
import { glass, radius, space, useColors } from '@/lib/theme';

/** Room the floating tab bar takes at the bottom of a tab screen. */
export const TabBarSpace = createContext(0);

/**
 * A page on the colour wash. Under a navigation header it slides beneath frosted
 * glass; elsewhere it starts below the clock.
 */
export function Screen({
  children,
  scroll = true,
  refreshControl,
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  const header = useHeaderHeight();
  const tabBar = useContext(TabBarSpace);
  const page = useRef<ComponentRef<typeof View>>(null);
  const [scrolled, setScrolled] = useState(false);
  const hasHeader = header > 0;
  const content = [
    styles.content,
    { paddingBottom: space.xxl + (tabBar || insets.bottom) },
    hasHeader ? { paddingTop: header + space.md } : null,
    contentStyle,
  ];
  return (
    <View style={styles.flex}>
      <BlurTargetView ref={page} style={styles.flex}>
        <Aurora />
        {scroll ? (
          <ScrollView
            style={hasHeader ? null : { marginTop: insets.top }}
            contentContainerStyle={content}
            refreshControl={refreshControl && hasHeader ? cloneElement(refreshControl, { progressViewOffset: header }) : refreshControl}
            onScroll={hasHeader ? (e) => setScrolled(e.nativeEvent.contentOffset.y > 4) : undefined}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            contentInsetAdjustmentBehavior={hasHeader ? 'never' : 'automatic'}
            scrollIndicatorInsets={{ top: hasHeader ? header : 0 }}>
            <RingBar />
            <SyncBanner />
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, { marginTop: hasHeader ? 0 : insets.top }, content]}>{children}</View>
        )}
      </BlurTargetView>
      {hasHeader ? <Frost target={page} style={{ bottom: undefined, height: header, opacity: scrolled ? 1 : 0 }} /> : null}
    </View>
  );
}

export function Title({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: space.lg }}>
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {children}
      </Text>
      {subtitle ? <Text style={[styles.subtitle, { color: c.textMuted }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function SectionHeader({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.sectionRow}>
      <Text style={[styles.section, { color: c.textMuted }]}>{children}</Text>
      {right}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return <View style={[styles.card, glass(c), style]}>{children}</View>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  const c = useColors();
  return <Text style={[styles.body, { color: muted ? c.textMuted : c.text }, style]}>{children}</Text>;
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const c = useColors();
  const look = {
    primary: { backgroundColor: c.ink, boxShadow: c.shadow },
    secondary: glass(c),
    danger: { ...glass(c), backgroundColor: c.dangerSoft },
    ghost: null,
  }[variant];
  const fg = { primary: c.inkText, secondary: c.text, danger: c.danger, ghost: c.primary }[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPress={onPress}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.button,
        look,
        { opacity: isDisabled ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  color,
  background,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  color?: string;
  background?: string;
}) {
  const c = useColors();
  const fg = selected ? c.inkText : color ?? c.text;
  const content = <Text style={[styles.chipText, onPress ? { fontSize: 15 } : null, { color: fg }]}>{label}</Text>;
  if (!onPress) return <View style={[styles.chip, { backgroundColor: background ?? c.inset }]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        styles.chipTap,
        { backgroundColor: selected ? c.ink : background ?? c.chip, borderColor: selected ? c.ink : c.border, opacity: pressed ? 0.75 : 1 },
      ]}>
      {icon ? <Icon name={icon} size={18} color={fg} /> : null}
      {content}
    </Pressable>
  );
}

/** Scrolls sideways; `wrap` shows every chip at once, for short fixed sets. */
export function ChipRow({ children, wrap }: { children: ReactNode; wrap?: boolean }) {
  if (wrap) return <View style={[styles.chipRow, { flexDirection: 'row', flexWrap: 'wrap' }]}>{children}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={[styles.chipRow, { paddingHorizontal: space.lg }]}>
      {children}
    </ScrollView>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[styles.label, { color: c.textMuted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.textMuted}
        {...props}
        style={[
          styles.input,
          { color: c.text, backgroundColor: c.chip, borderColor: c.border },
          props.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null,
          props.style,
        ]}
      />
    </View>
  );
}

/** A tappable line in a menu or list. */
export function Row({
  icon,
  title,
  detail,
  badge,
  onPress,
  right,
}: {
  icon?: IconName;
  title: string;
  detail?: string;
  badge?: number;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const c = useColors();
  const body = (
    <>
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: c.primarySoft }]}>
          <Icon name={icon} color={c.primary} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, { color: c.text }]}>{title}</Text>
        {detail ? <Text style={{ color: c.textMuted, fontSize: 14 }}>{detail}</Text> : null}
      </View>
      {badge ? (
        <View style={[styles.rowBadge, { backgroundColor: c.primary }]}>
          <Text style={{ color: c.primaryText, fontSize: 13, fontWeight: '700' }}>{badge}</Text>
        </View>
      ) : null}
      {right ?? (onPress ? <Icon name="next" color={c.textMuted} /> : null)}
    </>
  );
  const box = [styles.row, glass(c)];
  if (!onPress) return <View style={box}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, badge ? `${badge} new` : null].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [...box, { opacity: pressed ? 0.8 : 1 }]}>
      {body}
    </Pressable>
  );
}

export function Checkbox({ checked, label, onPress }: { checked: boolean; label: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: !onPress }}
      accessibilityLabel={label}
      onPress={onPress}
      disabled={!onPress}
      style={styles.checkRow}>
      <View style={[styles.checkBox, { borderColor: checked ? c.primary : c.textMuted, backgroundColor: checked ? c.primary : 'transparent' }]}>
        {checked ? <Icon name="check" size={18} color={c.primaryText} /> : null}
      </View>
      <Text style={[styles.body, styles.flex, { color: checked ? c.textMuted : c.text, textDecorationLine: checked ? 'line-through' : 'none' }]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ProgressBar({ percent }: { percent: number }) {
  const c = useColors();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.inset, overflow: 'hidden' }}>
      <View style={{ height: 8, width: `${percent}%`, borderRadius: radius.pill, backgroundColor: c.primary }} />
    </View>
  );
}

/** A switch in the app's colours. */
export function Toggle(props: SwitchProps) {
  const c = useColors();
  return <Switch trackColor={{ false: c.inset, true: c.primary }} thumbColor="#FFFFFF" ios_backgroundColor={c.inset} {...props} />;
}

export function Empty({ title, body }: { title: string; body?: string }) {
  const c = useColors();
  return (
    <View style={[styles.empty, glass(c)]}>
      <Text style={[styles.emptyTitle, { color: c.text }]}>{title}</Text>
      {body ? <Text style={[styles.body, { color: c.textMuted, textAlign: 'center' }]}>{body}</Text> : null}
    </View>
  );
}

export function ErrorBanner({ message }: { message: string | null | undefined }) {
  const c = useColors();
  if (!message) return null;
  return (
    <View style={[styles.banner, { backgroundColor: c.dangerSoft }]} accessibilityRole="alert">
      <Text style={{ color: c.danger }}>{message}</Text>
    </View>
  );
}

export function Loading() {
  const c = useColors();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={c.primary} />
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, paddingTop: space.lg },
  title: { fontSize: 32, fontWeight: '700', letterSpacing: -0.8 },
  subtitle: { fontSize: 16, marginTop: 4 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm },
  section: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  card: { borderRadius: radius.lg, padding: space.lg },
  body: { fontSize: 16, lineHeight: 22 },
  button: { minHeight: 52, borderRadius: radius.pill, paddingHorizontal: space.xl, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  /** Big enough for a thumb. */
  chipTap: { paddingHorizontal: space.lg, minHeight: 44, borderWidth: 1 },
  chipText: { fontSize: 14, fontWeight: '600' },
  chipRow: { gap: space.sm, paddingVertical: 6 },
  /** Chips run off the edge of the page or card instead of being cut short of it. */
  chipScroll: { marginHorizontal: -space.lg },
  label: { fontSize: 14, fontWeight: '600', marginBottom: space.xs },
  input: { borderWidth: 1, borderRadius: radius.md, minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.md, fontSize: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.lg,
    marginBottom: space.md,
  },
  rowIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowBadge: { minWidth: 22, height: 22, borderRadius: radius.pill, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, flex: 1 },
  checkBox: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', borderRadius: radius.lg, marginTop: space.md, paddingHorizontal: space.lg, paddingVertical: space.xxl, gap: space.sm },
  emptyTitle: { fontSize: 17, fontWeight: '600' },
  banner: { padding: space.md, borderRadius: radius.md, marginBottom: space.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
});
