import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { deleteRhythm, listRhythms, saveRhythm } from '@/api/rhythms';
import { Button, Card, Chip, ChipRow, ErrorBanner, Field, Loading, Screen } from '@/components/ui';
import { rhythmProblem, toLines, WEEK_ORDER, WEEKDAYS, type RhythmLine } from '@/core/rhythms';
import { confirm } from '@/lib/confirm';
import { syncRhythmReminders } from '@/lib/notify';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

const BLANK: RhythmLine = { title: '', days: [1, 2, 3, 4, 5], reminder: '' };

/** Creates a rhythm, or edits the one in `?id=`. */
export default function EditRhythm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const userId = useUserId();
  const { activeWorkspaceId } = useWorkspace();
  const [nameDraft, setName] = useState<string | null>(null);
  const [linesDraft, setLines] = useState<RhythmLine[] | null>(null);
  const { busy, error, setError, run } = useAction();
  const { data: rhythms, error: loadError } = useData(id ? `rhythm-edit:${id}` : null, () => listRhythms(userId));
  const existing = rhythms?.find((r) => r.id === id) ?? null;

  if (id && !rhythms && !loadError) return <Loading />;
  if (id && !existing) {
    return (
      <Screen edges={[]}>
        <ErrorBanner message={loadError ?? 'Rhythm not found'} />
      </Screen>
    );
  }

  const name = nameDraft ?? existing?.name ?? '';
  const lines = linesDraft ?? (existing ? toLines(existing.tasks) : [BLANK]);
  const change = (index: number, patch: Partial<RhythmLine>) =>
    setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  /** Reminders may need notification permission; ask now, while the reason is obvious. */
  const resync = async () => {
    const fresh = await listRhythms(userId);
    if (fresh.ok) await syncRhythmReminders(fresh.data, { askPermission: true });
  };

  const save = async () => {
    const problem = rhythmProblem(name, lines);
    if (problem) {
      setError(problem);
      return;
    }
    if (!activeWorkspaceId) {
      setError('Create or join a workspace first.');
      return;
    }
    const res = await run('save', () => saveRhythm({ existing, workspaceId: activeWorkspaceId, name, lines }, userId));
    if (!res.ok) return;
    await resync();
    router.back();
  };

  const remove = async () => {
    if (!existing || !(await confirm(`Delete ${existing.name}?`, 'Its history goes with it.', 'Delete'))) return;
    if (!(await run('delete', () => deleteRhythm(existing.id))).ok) return;
    await resync();
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: id ? 'Edit rhythm' : 'New rhythm' }} />
      <Screen edges={[]}>
        <Field label="Rhythm name" value={name} onChangeText={setName} maxLength={100} placeholder="Morning routine" />
        {lines.map((line, i) => (
          <Card key={i} style={{ marginBottom: space.md }}>
            <Field label="Habit" value={line.title} onChangeText={(title) => change(i, { title })} maxLength={200} placeholder="Plan the day" />
            <ChipRow wrap>
              {WEEK_ORDER.map((d) => (
                <Chip
                  key={d}
                  label={WEEKDAYS[d]}
                  selected={line.days.includes(d)}
                  onPress={() => change(i, { days: line.days.includes(d) ? line.days.filter((x) => x !== d) : [...line.days, d] })}
                />
              ))}
            </ChipRow>
            <Field
              label="Remind me at (24-hour, optional)"
              value={line.reminder}
              onChangeText={(reminder) => change(i, { reminder })}
              placeholder="07:30"
              keyboardType="numbers-and-punctuation"
              maxLength={5}
            />
            {lines.length > 1 ? <Button label="Remove habit" variant="ghost" onPress={() => setLines(lines.filter((_, x) => x !== i))} /> : null}
          </Card>
        ))}
        <Button label="Add another habit" variant="secondary" onPress={() => setLines([...lines, BLANK])} />
        <Button label="Save rhythm" onPress={save} loading={busy === 'save'} disabled={busy !== null} style={{ marginTop: space.md, marginBottom: space.md }} />
        <ErrorBanner message={error} />
        {existing ? <Button label="Delete rhythm" variant="danger" onPress={remove} loading={busy === 'delete'} disabled={busy !== null} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
