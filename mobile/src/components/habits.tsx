import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setRhythmDone } from '@/api/rhythms';
import { Icon } from '@/components/glass';
import { Card, ErrorBanner, Row, SectionHeader } from '@/components/ui';
import { chainSummary, comebackLine, streakLabel, type ChainDay, type Habit } from '@/core/habits';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useUserId } from '@/providers/auth';

/** The last four weeks as squares. Shape as well as colour tells the states apart. */
export function HabitChain({ chain }: { chain: ChainDay[] }) {
  const c = useColors();
  const look = {
    done: { backgroundColor: c.primary },
    missed: { borderWidth: 1, borderColor: c.textMuted },
    open: { borderWidth: 2, borderColor: c.primary },
    off: { backgroundColor: c.inset, height: 4 },
  };
  return (
    <View accessible accessibilityLabel={chainSummary(chain)} style={{ gap: space.xs }}>
      <View style={styles.chain}>
        {chain.map((d) => (
          <View key={d.date} style={[styles.day, look[d.state]]} />
        ))}
      </View>
      <Text style={{ color: c.textMuted, fontSize: 13 }}>{chainSummary(chain)}</Text>
    </View>
  );
}

function HabitRow({ habit, onPress }: { habit: Habit; onPress: () => void }) {
  const c = useColors();
  const { doneToday } = habit;
  const comeback = comebackLine(habit);
  const streak = streakLabel(habit.streak);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: doneToday }}
      accessibilityLabel={habit.title}
      accessibilityHint={comeback ?? streak ?? undefined}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.box, { borderColor: doneToday ? c.primary : c.textMuted, backgroundColor: doneToday ? c.primary : 'transparent' }]}>
        {doneToday ? <Icon name="check" size={18} color={c.primaryText} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: doneToday ? c.textMuted : c.text, textDecorationLine: doneToday ? 'line-through' : 'none' }}>{habit.title}</Text>
        {comeback ? <Text style={{ color: c.warning, fontSize: 14 }}>{comeback}</Text> : null}
      </View>
      {streak ? <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{doneToday ? `🔥 ${streak}` : streak}</Text> : null}
    </Pressable>
  );
}

/** Today's habits. The phone's copy changes at once, and the screen follows it, online or not. */
export function HabitsToday({ habits, todayKey, link }: { habits: Habit[]; todayKey: string; link?: boolean }) {
  const userId = useUserId();
  const c = useColors();
  const { error, run } = useAction();
  const due = habits.filter((h) => h.todayId);
  if (due.length === 0) return null;

  const tick = (h: Habit) => {
    if (!h.doneToday) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void run(h.key, () => setRhythmDone(userId, h.todayId!, todayKey, !h.doneToday));
  };

  return (
    <View>
      <SectionHeader
        right={
          link ? (
            <Pressable accessibilityRole="link" onPress={() => router.push('/rhythms')} hitSlop={14}>
              <Text style={{ color: c.primary, fontSize: 14, fontWeight: '600' }}>See streaks</Text>
            </Pressable>
          ) : undefined
        }>
        {`Habits · ${due.filter((h) => h.doneToday).length} of ${due.length}`}
      </SectionHeader>
      <ErrorBanner message={error} />
      <Card style={{ paddingVertical: space.xs }}>
        {due.map((h) => (
          <HabitRow key={h.key} habit={h} onPress={() => tick(h)} />
        ))}
      </Card>
    </View>
  );
}

export function FirstHabit() {
  return (
    <Row
      icon="rhythm"
      title="Start one small habit"
      detail="Pick something that takes two minutes. It shows up here every day you plan it."
      onPress={() => router.push('/rhythm/edit')}
    />
  );
}

const styles = StyleSheet.create({
  chain: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 14 },
  day: { flex: 1, height: 14, borderRadius: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingVertical: space.xs },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
