import { View } from 'react-native';

import { Body, Button, Card } from '@/components/ui';
import { openAlarmSetting, useAlarmProblems } from '@/lib/alarms';
import { space, useColors } from '@/lib/theme';

/** Says so, with the fix one tap away, when a phone setting would stop alarms ringing properly. */
export function AlarmHelp() {
  const c = useColors();
  const { problems } = useAlarmProblems();
  return (
    <View style={{ gap: space.sm, marginBottom: problems.length ? space.md : 0 }}>
      {problems.map(({ setting, text }) => (
        <Card key={text} style={{ backgroundColor: c.warningSoft, borderColor: c.warningSoft }}>
          <Body>{text}</Body>
          {setting ? (
            <Button label="Fix it" variant="secondary" onPress={() => openAlarmSetting(setting)} style={{ marginTop: space.sm }} />
          ) : null}
        </Card>
      ))}
    </View>
  );
}
