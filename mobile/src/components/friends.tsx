import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { listFriends } from '@/api/friends';
import { Icon } from '@/components/glass';
import { Card, SectionHeader } from '@/components/ui';
import { firstName, friendLine, friendState } from '@/core/friends';
import { dateKeyInTimeZone, deviceTimeZone } from '@/core/tasks';
import { radius, space, useColors } from '@/lib/theme';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';

const WASH = [
  ['196, 176, 255', '150, 232, 214'],
  ['255, 200, 168', '255, 176, 196'],
  ['150, 232, 214', '206, 236, 150'],
  ['168, 212, 255', '196, 176, 255'],
];

/** The first letter of a name on a soft colour that stays theirs. */
export function Avatar({ name, size = 48 }: { name: string; size?: number }) {
  const seed = Array.from(name).reduce((n, ch) => n + ch.charCodeAt(0), 0);
  const [a, b] = WASH[seed % WASH.length];
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: `rgb(${a})`, backgroundImage: `linear-gradient(135deg, rgb(${a}), rgb(${b}))` },
      ]}>
      <Text style={{ color: '#14181C', fontSize: size * 0.4, fontWeight: '700' }}>{name.trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

export function useFriends() {
  const userId = useUserId();
  const todayKey = dateKeyInTimeZone(new Date(), deviceTimeZone());
  return { todayKey, ...useData(`friends:${userId}:${todayKey}`, () => listFriends(userId, todayKey)) };
}

/** How friends are doing today, on the page where the day is planned. */
export function FriendsStrip() {
  const c = useColors();
  const { data } = useFriends();
  if (!data?.length) return null;
  return (
    <View>
      <SectionHeader>Friends</SectionHeader>
      <Card style={{ paddingVertical: space.xs }}>
        {data.slice(0, 4).map((f, i) => (
          <Pressable
            key={f.id}
            accessibilityRole="link"
            onPress={() => router.push('/friends')}
            style={({ pressed }) => [styles.line, i > 0 && { borderTopWidth: 1, borderTopColor: c.line }, { opacity: pressed ? 0.7 : 1 }]}>
            <Avatar name={f.name} size={36} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: friendState(f.habits) === 'slipping' ? c.warning : c.text, fontSize: 16 }}>{friendLine(f.name, f.habits)}</Text>
              {f.lastNote ? (
                <Text numberOfLines={1} style={{ color: c.textMuted, fontSize: 14 }}>
                  {`${firstName(f.name)} ${f.lastNote.kind === 'cheer' ? 'cheered you' : 'nudged you'}: ${f.lastNote.body}`}
                </Text>
              ) : null}
            </View>
            <Icon name="next" color={c.textMuted} />
          </Pressable>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.7)' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm, borderRadius: radius.sm },
});
