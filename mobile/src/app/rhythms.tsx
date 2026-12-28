import { router } from 'expo-router';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { listHabits } from '@/api/rhythms';
import { HabitChain, HabitsToday } from '@/components/habits';
import { Quote } from '@/components/quote';
import { Button, Card, Empty, ErrorBanner, Loading, Screen, SectionHeader } from '@/components/ui';
import { dayMoment, streakLabel } from '@/core/habits';
import { toLines, WEEK_ORDER, WEEKDAYS } from '@/core/rhythms';
import { dateKeyInTimeZone, deviceTimeZone } from '@/core/tasks';
import { space, useColors } from '@/lib/theme';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';

export default function Rhythms() {
  const c = useColors();
  const userId = useUserId();
  // Device-local, like the reminders themselves.
  const todayKey = dateKeyInTimeZone(new Date(), deviceTimeZone());
  const { data, error, refreshing, reload } = useData(`habits:${userId}:${todayKey}`, () => listHabits(userId, todayKey));
  if (!data) return error ? <Screen><ErrorBanner message={error} /></Screen> : <Screen scroll={false}><Loading /></Screen>;

  const habits = data.flatMap((d) => d.habits);
  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <ErrorBanner message={error} />
      <Quote moment={habits.length === 0 ? 'start' : dayMoment(habits)} />
      {data.length === 0 ? (
        <Empty title="No habits yet" body="Pick one so small it takes two minutes, like opening your notes or writing one sentence. You can grow it later." />
      ) : (
        <>
          <HabitsToday habits={habits} todayKey={todayKey} />
          <SectionHeader>Your rhythms</SectionHeader>
          <Text style={{ color: c.textMuted, fontSize: 14, marginBottom: space.sm }}>
            Each square is a day in the last 4 weeks. Missing one is fine. Just never miss twice.
          </Text>
          {data.map(({ rhythm, habits: own }) => {
            const days = new Map(toLines(rhythm.tasks).map((l) => [l.title, WEEK_ORDER.filter((d) => l.days.includes(d)).map((d) => WEEKDAYS[d]).join(', ')]));
            return (
              <Card key={rhythm.id} style={{ marginBottom: space.md, gap: space.lg }}>
                <View style={styles.head}>
                  <Text style={[styles.name, { color: c.text }]}>{rhythm.name}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${rhythm.name}`}
                    hitSlop={12}
                    style={styles.edit}
                    onPress={() => router.push({ pathname: '/rhythm/edit', params: { id: rhythm.id } })}>
                    <Text style={{ color: c.primary, fontWeight: '600' }}>Edit</Text>
                  </Pressable>
                </View>
                {own.map((h) => (
                  <View key={h.key} style={{ gap: space.xs }}>
                    <View style={styles.head}>
                      <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{h.title}</Text>
                      <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>
                        {streakLabel(h.streak) ?? 'No streak yet'}
                        {h.best > h.streak ? <Text style={{ color: c.textMuted, fontWeight: '400' }}>{` · best ${h.best}`}</Text> : null}
                      </Text>
                    </View>
                    <Text style={{ color: c.textMuted, fontSize: 14 }}>{days.get(h.title)}</Text>
                    <HabitChain chain={h.chain} />
                  </View>
                ))}
              </Card>
            );
          })}
        </>
      )}
      <Button label="New rhythm" onPress={() => router.push('/rhythm/edit')} style={{ marginTop: space.md }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  edit: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  name: { fontSize: 17, fontWeight: '700', flex: 1 },
});
