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
  const content = <Text style={[styles.chipText, { color: fg }]}>{label}</Text>;
  if (!onPress) return <View style={[styles.chip, { backgroundColor: bg }]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.chip, { backgroundColor: bg, opacity: pressed ? 0.75 : 1 }]}>
      {content}
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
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
  section: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  body: { fontSize: 15, lineHeight: 21 },
  button: { minHeight: 48, borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  chip: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, minHeight: 32, justifyContent: 'center' },
  chipText: { fontSize: 13, fontWeight: '600' },
  chipRow: { gap: space.sm, paddingVertical: space.xs },
  label: { fontSize: 13, fontWeight: '600', marginBottom: space.xs },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.md, fontSize: 16 },
  empty: { alignItems: 'center', paddingVertical: space.xxl, gap: space.sm },
  emptyTitle: { fontSize: 17, fontWeight: '600' },
  banner: { padding: space.md, borderRadius: radius.md, marginBottom: space.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
});
