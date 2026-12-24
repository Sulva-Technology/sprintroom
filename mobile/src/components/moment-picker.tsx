import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, Text } from 'react-native';

import { uses24Hour } from '@/core/alarms';
import { radius, space, useColors } from '@/lib/theme';

export type MomentPickerProps = {
  mode: 'time' | 'date';
  label: string;
  value: Date;
  /** `value` as the user reads it. */
  text: string;
  minimumDate?: Date;
  onChange: (next: Date) => void;
};

/** The phone's own time or date picker: a wheel on iOS, a dialog on Android. */
export function MomentPicker({ mode, label, value, text, minimumDate, onChange }: MomentPickerProps) {
  const c = useColors();
  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker
        accessibilityLabel={label}
        mode={mode}
        display={mode === 'time' ? 'spinner' : 'compact'}
        value={value}
        minimumDate={minimumDate}
        onValueChange={(_event, next) => onChange(next)}
        style={mode === 'time' ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' }}
      />
    );
  }
  const open = () =>
    DateTimePickerAndroid.open({
      mode,
      value,
      minimumDate,
      is24Hour: uses24Hour(),
      onValueChange: (_event, next) => onChange(next),
    });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${text}`}
      onPress={open}
      style={({ pressed }) => ({
        alignItems: 'center',
        padding: space.lg,
        borderRadius: radius.lg,
        backgroundColor: c.chip,
        opacity: pressed ? 0.8 : 1,
      })}>
      <Text style={{ color: c.text, fontSize: mode === 'time' ? 52 : 17, fontWeight: mode === 'time' ? '300' : '600' }}>{text}</Text>
    </Pressable>
  );
}
