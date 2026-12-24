import { useState } from 'react';

import { Field } from '@/components/ui';
import { localDateKey, localTime, toDate } from '@/core/alarms';
import { parseTime } from '@/core/rhythms';

import type { MomentPickerProps } from './moment-picker';

/** Browser stand-in: type the value. The apps use the phone's picker. */
export function MomentPicker({ mode, label, value, onChange }: MomentPickerProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const day = localDateKey(value.getTime());
  const time = localTime(value.getTime());
  return (
    <Field
      label={label}
      value={draft ?? (mode === 'time' ? time : day)}
      onChangeText={(next) => {
        setDraft(next);
        const parsed = mode === 'time' ? parseTime(next) : /^\d{4}-\d{2}-\d{2}$/.test(next) ? next : null;
        if (parsed) onChange(mode === 'time' ? toDate(day, parsed) : toDate(parsed, time));
      }}
    />
  );
}
