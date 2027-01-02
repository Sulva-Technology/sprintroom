import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/friends';
import { Icon } from '@/components/glass';
import { HabitChain } from '@/components/habits';
import { TaskRow } from '@/components/task-row';
import { Card, Chip, ChipRow, ProgressBar, Row, Toggle } from '@/components/ui';
import { CHAIN_DAYS, shiftDay, streakLabel, type ChainDay } from '@/core/habits';
import type { TourStep } from '@/core/tour';
import { glass, radius, space, useColors } from '@/lib/theme';

const TODAY = '2027-01-04';

const TASK = {
  id: 'sample',
  title: 'Send the proposal',
  status: 'today',
  priority: 'high',
  deadline: TODAY,
  project_name: 'New client',
  blocked_reason: null,
} as Parameters<typeof TaskRow>[0]['task'];

const MISSED = [9, 20];
const CHAIN: ChainDay[] = Array.from({ length: CHAIN_DAYS }, (_, i) => ({
  date: shiftDay(TODAY, i + 1 - CHAIN_DAYS),
  state: MISSED.includes(i) ? 'missed' : 'done',
}));
const STREAK = CHAIN_DAYS - 1 - MISSED[1];

function Habit({ title }: { title: string }) {
  const c = useColors();
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.line}>
        <Text style={[styles.strong, styles.flex, { color: c.text }]}>{title}</Text>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{`🔥 ${streakLabel(STREAK)}`}</Text>
      </View>
      <HabitChain chain={CHAIN} />
    </View>
  );
}

function Scene({ id }: { id: TourStep['id'] }) {
  const c = useColors();
  switch (id) {
    case 'welcome':
      return (
        <View>
          <Row icon="day" title="Plan the day" detail="Know what matters before it starts" />
          <Row icon="focus" title="Do the work" detail="One task, one timer, no switching" />
          <Row icon="rhythm" title="Keep small habits" detail="A little every day adds up" />
          <Row icon="friends" title="Stay accountable" detail="With friends who cheer and nudge" />
        </View>
      );
    case 'day':
      return (
        <View style={{ gap: space.md }}>
          <View style={[styles.line, styles.add, glass(c)]}>
            <Text style={[styles.flex, { color: c.textMuted, fontSize: 16 }]}>Add a task for today</Text>
            <Text style={{ color: c.primary, fontWeight: '600' }}>Details</Text>
          </View>
          <TaskRow task={TASK} todayKey={TODAY} />
        </View>
      );
    case 'focus':
      return (
        <Card style={{ gap: space.md }}>
          <Text style={[styles.clock, { color: c.text }]}>17:42</Text>
          <ProgressBar percent={30} />
          <ChipRow wrap>
            <Chip icon="rain" label="Rain" selected onPress={noop} />
            <Chip icon="ocean" label="Ocean" onPress={noop} />
            <Chip icon="fire" label="Fireplace" onPress={noop} />
          </ChipRow>
        </Card>
      );
    case 'habits':
      return (
        <Card>
          <Habit title="Read one page" />
        </Card>
      );
    case 'friends':
      return (
        <Card style={{ gap: space.lg }}>
          <View style={styles.line}>
            <Avatar name="Grace" />
            <View style={styles.flex}>
              <Text style={[styles.strong, { color: c.text, fontSize: 18 }]}>Grace</Text>
              <Text style={{ color: c.textMuted, fontSize: 15 }}>Grace did it today</Text>
            </View>
          </View>
          <View style={[styles.note, { backgroundColor: c.primarySoft }]}>
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>
              <Text style={{ fontWeight: '700' }}>Grace cheered you on: </Text>
              {`Read one page, ${STREAK} in a row. Proud of you!`}
            </Text>
          </View>
        </Card>
      );
    case 'alarms':
      return (
        <Card style={styles.line}>
          <View style={styles.flex}>
            <Text style={[styles.time, { color: c.text }]}>06:30</Text>
            <Text style={{ color: c.textMuted }}>Wake up · Weekdays</Text>
          </View>
          <Toggle value />
        </Card>
      );
    case 'team':
      return (
        <View>
          <Row icon="projects" title="New client" detail="3 open, 5 done" />
          <Row icon="inbox" title="Grace assigned you a task" detail="Send the proposal" />
          <Row icon="sync" title="No signal?" detail="Keep working. It uploads later." right={<Icon name="check" color={c.primary} />} />
        </View>
      );
  }
}

const noop = () => undefined;

/** A picture made of the app's own parts. Nothing in it can be pressed, and screen readers skip it. */
export function TourScene({ id }: { id: TourStep['id'] }) {
  return (
    <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Scene id={id} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  strong: { fontSize: 16, fontWeight: '700' },
  add: { borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 52 },
  clock: { fontSize: 60, fontWeight: '200', letterSpacing: -2, textAlign: 'center', fontVariant: ['tabular-nums'] },
  time: { fontSize: 36, fontWeight: '300', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  note: { borderRadius: radius.md, padding: space.md },
});
