import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type RefreshControlProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { RingBar } from '@/components/ring-bar';
import { SyncBanner } from '@/components/sync-banner';
import { radius, space, useColors } from '@/lib/theme';

export function Screen({
  children,
  scroll = true,
  refreshControl,
  edges = ['top'],
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  // On the web build the tab bar floats over the top of tab screens; native tab bars sit at the bottom.
  const webTabInset = Platform.OS === 'web' && edges.includes('top') ? { paddingTop: 72 } : null;
  contentStyle = [webTabInset, contentStyle];
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: c.background }]} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.content, contentStyle]}
          refreshControl={refreshControl}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic">
          <RingBar />
          <SyncBanner />
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.flex, styles.content, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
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
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>;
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
  const bg = { primary: c.primary, secondary: c.chip, danger: c.dangerSoft, ghost: 'transparent' }[variant];
  const fg = { primary: c.primaryText, secondary: c.text, danger: c.danger, ghost: c.primary }[variant];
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
        { backgroundColor: bg, opacity: isDisabled ? 0.5 : pressed ? 0.8 : 1 },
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
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  color?: string;
  background?: string;
}) {
  const c = useColors();
  const fg = selected ? c.primaryText : color ?? c.text;
  const bg = selected ? c.primary : background ?? c.chip;
  const content = <Text style={[styles.chipText, onPress ? { fontSize: 15 } : null, { color: fg }]}>{label}</Text>;
  if (!onPress) return <View style={[styles.chip, { backgroundColor: bg }]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, styles.chipTap, { backgroundColor: bg, opacity: pressed ? 0.75 : 1 }]}>
      {content}
    </Pressable>
  );
}

/** Scrolls sideways; `wrap` shows every chip at once, for short fixed sets. */
export function ChipRow({ children, wrap }: { children: ReactNode; wrap?: boolean }) {
  if (wrap) return <View style={[styles.chipRow, { flexDirection: 'row', flexWrap: 'wrap' }]}>{children}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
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
          { color: c.text, backgroundColor: c.card, borderColor: c.border },
          props.multiline ? { minHeight: 96, textAlignVertical: 'top' } : null,
          props.style,
        ]}
      />
    </View>
  );
}

/** A tappable line in a menu or list. */
export function Row({
  title,
  detail,
  badge,
  onPress,
  right,
}: {
  title: string;
  detail?: string;
  badge?: number;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const c = useColors();
  const body = (
    <>
      <View style={styles.flex}>
        <Text style={[styles.rowTitle, { color: c.text }]}>{title}</Text>
        {detail ? <Text style={{ color: c.textMuted, fontSize: 14 }}>{detail}</Text> : null}
      </View>
      {badge ? (
        <View style={[styles.rowBadge, { backgroundColor: c.primary }]}>
          <Text style={{ color: c.primaryText, fontSize: 13, fontWeight: '700' }}>{badge}</Text>
        </View>
      ) : null}
      {right ?? (onPress ? <Text style={{ color: c.textMuted, fontSize: 20 }}>›</Text> : null)}
    </>
  );
  const box = [styles.row, { backgroundColor: c.card, borderColor: c.border }];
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
        {checked ? <Text style={{ color: c.primaryText, fontSize: 14, fontWeight: '700' }}>✓</Text> : null}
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
      style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.chip, overflow: 'hidden' }}>
      <View style={{ height: 8, width: `${percent}%`, backgroundColor: c.primary }} />
    </View>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  const c = useColors();
  return (
    <View style={styles.empty}>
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
  content: { padding: space.lg, paddingBottom: space.xxl * 2 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, marginTop: 2 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.sm },
  section: { fontSize: 14, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  body: { fontSize: 16, lineHeight: 22 },
  button: { minHeight: 48, borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, minHeight: 32, justifyContent: 'center' },
  /** Big enough for a thumb. */
  chipTap: { paddingHorizontal: space.lg, minHeight: 44 },
  chipText: { fontSize: 14, fontWeight: '600' },
  chipRow: { gap: space.sm, paddingVertical: space.xs },
  label: { fontSize: 14, fontWeight: '600', marginBottom: space.xs },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.md, fontSize: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
  },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowBadge: { minWidth: 22, height: 22, borderRadius: radius.pill, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, flex: 1 },
  checkBox: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingVertical: space.xxl, gap: space.sm },
  emptyTitle: { fontSize: 17, fontWeight: '600' },
  banner: { padding: space.md, borderRadius: radius.md, marginBottom: space.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
});
