import { Chip, ChipRow, SectionHeader } from '@/components/ui';
import { FOCUS_SOUNDS } from '@/core/sounds';
import { pickFocusSound, useFocusSound } from '@/lib/focus-sound';

/** `sessionId` is the running session, or null before one starts. */
export function SoundPicker({ sessionId }: { sessionId: string | null }) {
  const choice = useFocusSound();
  // A session started on the web is quiet here until a sound is picked for it.
  const selected = sessionId && choice.sessionId !== sessionId ? 'off' : choice.id;
  return (
    <>
      <SectionHeader>Sound</SectionHeader>
      <ChipRow>
        {FOCUS_SOUNDS.map((s) => (
          <Chip key={s.id} label={s.label} icon={s.id} selected={selected === s.id} onPress={() => pickFocusSound(s.id, sessionId)} />
        ))}
      </ChipRow>
    </>
  );
}
