import { router } from 'expo-router';
import { useEffect } from 'react';
import { RefreshControl } from 'react-native';

import { listRhythmLogs, listRhythms, setRhythmDone } from '@/api/rhythms';
import { Button, Card, Checkbox, Empty, ErrorBanner, Loading, Row, Screen, SectionHeader } from '@/components/ui';
import { toLines, WEEK_ORDER, WEEKDAYS, weekdayOf } from '@/core/rhythms';
import { dateKeyInTimeZone, deviceTimeZone } from '@/core/tasks';
import { syncRhythmReminders } from '@/lib/notify';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';

export default function Rhythms() {
  const c = useColors();
  const userId = useUserId();
  // Device-local, like the reminders themselves.
  const todayKey = dateKeyInTimeZone(new Date(), deviceTimeZone());
  const { error: toggleError, run } = useAction();
  const { data, error, refreshing, reload, setData } = useData(`rhythms:${userId}:${todayKey}`, async () => {
    const [rhythms, done] = await Promise.all([listRhythms(userId), listRhythmLogs(userId, todayKey)]);
    if (!rhythms.ok) return rhythms;
    if (!done.ok) return done;
    return { ok: true as const, data: { rhythms: rhythms.data, done: done.data } };
  });
  const rhythms = data?.rhythms;

  useEffect(() => {
    if (rhythms) void syncRhythmReminders(rhythms);
  }, [rhythms]);

  if (!data) return error ? <Screen edges={[]}><ErrorBanner message={error} /></Screen> : <Loading />;

  const today = data.rhythms.flatMap((r) => r.tasks).filter((t) => t.day_of_week === weekdayOf(todayKey));
  const toggle = async (id: string) => {
    const isDone = !data.done.includes(id);
    setData({ ...data, done: isDone ? [...data.done, id] : data.done.filter((d) => d !== id) });
    if (!(await run(id, () => setRhythmDone(userId, id, todayKey, isDone))).ok) void reload();
  };

  return (
    <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <ErrorBanner message={error ?? toggleError} />
      {data.rhythms.length === 0 ? (
        <Empty title="No rhythms yet" body="Habits that repeat every week, like planning on Monday or sending invoices on Friday." />
      ) : (
        <>
          <SectionHeader>{`Today · ${today.filter((t) => data.done.includes(t.id)).length} of ${today.length}`}</SectionHeader>
          <Card style={{ paddingVertical: space.sm }}>
            {today.length === 0 ? <Empty title="Nothing scheduled today" /> : null}
            {today.map((t) => (
              <Checkbox key={t.id} label={t.title} checked={data.done.includes(t.id)} onPress={() => void toggle(t.id)} />
            ))}
          </Card>
          <SectionHeader>Your rhythms</SectionHeader>
          {data.rhythms.map((r) => (
            <Row
              key={r.id}
              title={r.name}
              detail={toLines(r.tasks)
                .map((l) => `${l.title} (${WEEK_ORDER.filter((d) => l.days.includes(d)).map((d) => WEEKDAYS[d]).join(', ')})`)
                .join('\n')}
              onPress={() => router.push({ pathname: '/rhythm/edit', params: { id: r.id } })}
            />
          ))}
        </>
      )}
      <Button label="New rhythm" onPress={() => router.push('/rhythm/edit')} style={{ marginTop: space.md }} />
    </Screen>
  );
}
