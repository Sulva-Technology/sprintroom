import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';

import { createFriendCode, getMySharing, joinFriend, leaveFriend, savePromise, sendFriendNote, setHabitShared } from '@/api/friends';
import { Avatar, useFriends } from '@/components/friends';
import { HabitChain } from '@/components/habits';
import { Quote } from '@/components/quote';
import { Body, Button, Card, ErrorBanner, Field, Loading, Screen, Toggle } from '@/components/ui';
import { defaultNote, firstName, friendLine, friendState, inviteText, NOTE_MAX, PROMISE_MAX, type FriendCard, type NoteKind } from '@/core/friends';
import { streakLabel } from '@/core/habits';
import { confirm } from '@/lib/confirm';
import { ensureNotificationPermission } from '@/lib/notify';
import { radius, space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';

function Heading({ children }: { children: string }) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" style={{ color: c.text, fontSize: 18, fontWeight: '700' }}>
      {children}
    </Text>
  );
}

function Friend({ friend, todayKey }: { friend: FriendCard; todayKey: string }) {
  const c = useColors();
  const { busy, error, run } = useAction();
  const [words, setWords] = useState('');
  const who = firstName(friend.name);
  const slipping = friendState(friend.habits) === 'slipping';
  const sentBoth = friend.cheeredToday && friend.nudgedToday;

  const send = async (kind: NoteKind) => {
    const body = words.trim() || defaultNote(kind, friend.habits);
    const res = await run(kind, () => sendFriendNote({ friendId: friend.friendId, name: who, kind, body, todayKey }));
    if (!res.ok) return;
    setWords('');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };
  const leave = async () => {
    if (await confirm(`Remove ${who}?`, "You will both stop seeing each other's habits.", 'Remove')) {
      await run('leave', () => leaveFriend(friend.id, who));
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Avatar name={friend.name} />
        <View style={{ flex: 1 }}>
          <Heading>{friend.name}</Heading>
          <Text style={{ color: slipping ? c.warning : c.textMuted, fontSize: 15 }}>{friendLine(friend.name, friend.habits)}</Text>
        </View>
      </View>

      {friend.lastNote ? (
        <View style={[styles.note, { backgroundColor: c.primarySoft }]}>
          <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>
            <Text style={{ fontWeight: '700' }}>{`${who} ${friend.lastNote.kind === 'cheer' ? 'cheered you on' : 'nudged you'}: `}</Text>
            {friend.lastNote.body}
          </Text>
        </View>
      ) : null}
      {friend.promise ? (
        <Body style={{ fontSize: 15 }}>
          <Text style={{ fontWeight: '700' }}>Promise: </Text>
          {friend.promise}
        </Body>
      ) : null}

      {friend.habits.map((h) => (
        <View key={h.key} style={{ gap: space.xs }}>
          <View style={styles.head}>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '600', flex: 1 }}>{h.title}</Text>
            <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>
              {`${h.doneToday ? '🔥 ' : ''}${streakLabel(h.streak) ?? 'No streak yet'}`}
            </Text>
          </View>
          <HabitChain chain={h.chain} />
        </View>
      ))}

      <ErrorBanner message={error} />
      <View>
        {!sentBoth ? <Field label="Your own words (optional)" value={words} onChangeText={setWords} maxLength={NOTE_MAX} placeholder="Or leave it to us" /> : null}
        <View style={styles.pair}>
          <Button
            label={friend.cheeredToday ? 'Cheered today' : 'Cheer'}
            variant={slipping ? 'secondary' : 'primary'}
            disabled={friend.cheeredToday || busy !== null}
            onPress={() => void send('cheer')}
            style={styles.half}
          />
          <Button
            label={friend.nudgedToday ? 'Nudged today' : 'Nudge'}
            variant={slipping ? 'primary' : 'secondary'}
            disabled={friend.nudgedToday || busy !== null}
            onPress={() => void send('nudge')}
            style={styles.half}
          />
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${friend.name}`} onPress={() => void leave()} style={styles.remove}>
        <Text style={{ color: c.textMuted, fontSize: 15, fontWeight: '600' }}>Remove</Text>
      </Pressable>
    </Card>
  );
}

function Invite({ first }: { first: boolean }) {
  const c = useColors();
  const { busy, error, run } = useAction();
  const [code, setCode] = useState<string | null>(null);
  const share = (value: string) => Share.share({ message: inviteText(value) }).catch(() => undefined);
  const create = async () => {
    const res = await run('code', createFriendCode);
    if (!res.ok) return;
    setCode(res.data);
    // So the phone can say when the friend joins.
    void ensureNotificationPermission();
  };
  return (
    <Card style={styles.card}>
      <Heading>{first ? 'Invite your first friend' : 'Invite a friend'}</Heading>
      <ErrorBanner message={error} />
      {code ? (
        <>
          <Text selectable style={[styles.code, { color: c.text }]}>
            {code}
          </Text>
          <Body muted style={{ fontSize: 15 }}>
            Works once, for 7 days. Only give it to someone you trust.
          </Body>
          <Button label="Send it" onPress={() => void share(code)} />
        </>
      ) : (
        <>
          <Body muted style={{ fontSize: 15 }}>
            Get a code and send it on WhatsApp, by text, anywhere.
          </Body>
          <Button label="Get a code" onPress={() => void create()} loading={busy === 'code'} />
        </>
      )}
    </Card>
  );
}

function Join() {
  const { busy, error, run } = useAction();
  const [code, setCode] = useState('');
  const join = async () => {
    if (!(await run('join', () => joinFriend(code))).ok) return;
    setCode('');
    void ensureNotificationPermission();
  };
  return (
    <Card style={styles.card}>
      <Heading>Got a code?</Heading>
      <ErrorBanner message={error} />
      <View>
        <Field
          label="The code your friend sent you"
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          placeholder="ABCD-EFGH"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={40}
          returnKeyType="done"
          onSubmitEditing={() => void join()}
        />
        <Button label="Join" onPress={() => void join()} loading={busy === 'join'} disabled={!code.trim()} />
      </View>
    </Card>
  );
}

function Mine({ hasFriends }: { hasFriends: boolean }) {
  const c = useColors();
  const userId = useUserId();
  const { data } = useData(`sharing:${userId}`, () => getMySharing(userId));
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState<string | null>(null);
  if (!data) return null;
  const promise = draft ?? data.promise;
  const save = async () => {
    if ((await run('promise', () => savePromise(userId, promise))).ok) setDraft(null);
  };
  return (
    <>
      <ErrorBanner message={error} />
      <Card style={styles.card}>
        <View style={{ gap: space.xs }}>
          <Heading>What friends see</Heading>
          <Body muted style={{ fontSize: 15 }}>
            Only the habits you switch on, with their streak. Never your tasks, notes or work.
          </Body>
        </View>
        {hasFriends && data.habits.length > 0 && !data.habits.some((h) => h.shared) ? (
          <Text style={{ color: c.warning, fontSize: 15 }}>You share nothing yet, so your friends can&apos;t cheer you on.</Text>
        ) : null}
        {data.habits.length === 0 ? (
          <Button label="Start a habit first" variant="secondary" onPress={() => router.push('/rhythm/edit')} />
        ) : (
          <View>
            {data.habits.map((h) => (
              <View key={`${h.templateId}::${h.title}`} style={styles.share}>
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '600', flex: 1 }}>{h.title}</Text>
                <Toggle
                  value={h.shared}
                  onValueChange={(on) => void run('share', () => setHabitShared(h.templateId, h.title, on))}
                  accessibilityLabel={`Share ${h.title} with friends`}
                />
              </View>
            ))}
          </View>
        )}
      </Card>
      <Card style={styles.card}>
        <View style={{ gap: space.xs }}>
          <Heading>Your promise</Heading>
          <Body muted style={{ fontSize: 15 }}>
            {`Say what you will do, and what it costs you if you miss twice. ${hasFriends ? 'Your friends can read it.' : 'Friends you add can read it.'}`}
          </Body>
        </View>
        <View>
          <Field
            label="Promise"
            value={promise}
            onChangeText={setDraft}
            multiline
            maxLength={PROMISE_MAX}
            placeholder="I will read one page every day. If I miss twice, I buy lunch."
          />
          {draft !== null && draft.trim() !== data.promise ? (
            <Button label={draft.trim() ? 'Save promise' : 'Take it down'} onPress={() => void save()} loading={busy === 'promise'} />
          ) : null}
        </View>
      </Card>
    </>
  );
}

export default function Friends() {
  const c = useColors();
  const { data, error, refreshing, reload, todayKey } = useFriends();
  if (!data) return error ? <Screen><ErrorBanner message={error} /></Screen> : <Screen scroll={false}><Loading /></Screen>;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
        <ErrorBanner message={error} />
        <Quote moment="team" />
        {data.map((f) => (
          <Friend key={f.id} friend={f} todayKey={todayKey} />
        ))}
        <Invite first={data.length === 0} />
        <Join />
        <Mine hasFriends={data.length > 0} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg, marginBottom: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  note: { borderRadius: radius.md, padding: space.md },
  pair: { flexDirection: 'row', gap: space.sm },
  half: { flex: 1, paddingHorizontal: space.md },
  remove: { alignSelf: 'center', minHeight: 44, paddingHorizontal: space.lg, justifyContent: 'center', marginVertical: -space.sm },
  share: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  code: { fontSize: 32, fontWeight: '700', letterSpacing: 4, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
