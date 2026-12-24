import { View } from 'react-native';

import { Body, Button, Card } from '@/components/ui';
import { formatClock } from '@/core/alarms';
import { dismissAlarm, useAlarmActivity } from '@/lib/alarms';
import { space, useColors } from '@/lib/theme';

/** Stop a ringing alarm, or call off a snooze, from inside the app. */
export function RingBar() {
  const c = useColors();
  const { ringing, snoozed } = useAlarmActivity();
  if (!ringing && snoozed.length === 0) return null;
  return (
    <View style={{ gap: space.sm, marginBottom: space.md }}>
      {ringing ? (
        <Card style={{ backgroundColor: c.primarySoft, borderColor: c.primary }}>
          <Body style={{ fontWeight: '700', marginBottom: space.sm }}>{`Ringing: ${ringing.title}`}</Body>
          <Button label="Stop" onPress={() => void dismissAlarm(ringing.id)} />
        </Card>
      ) : null}
      {snoozed.map((s) => (
        <Card key={s.id}>
          <Body style={{ marginBottom: space.sm }}>{`${s.title} snoozed until ${formatClock(s.at)}`}</Body>
          <Button label="Cancel snooze" variant="secondary" onPress={() => void dismissAlarm(s.id)} />
        </Card>
      ))}
    </View>
  );
}
