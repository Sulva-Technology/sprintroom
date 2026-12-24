import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import {
  addChecklistItem,
  addComment,
  addSubtask,
  deleteChecklistItem,
  deleteComment,
  loadTaskExtras,
  setChecklistItem,
} from '@/api/task-extras';
import type { Member, Result, TaskWithProject } from '@/api/tasks';
import { Body, Button, Card, Checkbox, ErrorBanner, Field, Row, SectionHeader } from '@/components/ui';
import { timeAgo } from '@/core/pulse';
import { isTaskStatus, STATUS_LABELS } from '@/core/tasks';
import { confirm } from '@/lib/confirm';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useNow } from '@/lib/use-now';
import { useUserId } from '@/providers/auth';

function AddLine({ label, placeholder, busy, onAdd }: { label: string; placeholder: string; busy: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const add = async () => {
    if (text.trim() && (await onAdd(text))) setText('');
  };
  return (
    <View>
      <Field label={label} value={text} onChangeText={setText} placeholder={placeholder} onSubmitEditing={add} returnKeyType="done" maxLength={200} />
      {text.trim() ? <Button label="Add" variant="secondary" onPress={add} loading={busy} /> : null}
    </View>
  );
}

/** Subtasks, checklist and comments for one task, kept live. */
export function TaskExtras({ task, members, editable }: { task: TaskWithProject; members: Member[]; editable: boolean }) {
  const c = useColors();
  const userId = useUserId();
  const now = useNow(60_000);
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction();
  const { data, error: loadError, reload } = useData(`task-extras:${task.id}`, () => loadTaskExtras(task.id), [
    { table: 'task_comments', filter: `task_id=eq.${task.id}` },
    { table: 'tasks', filter: `parent_id=eq.${task.id}` },
  ]);

  const act = async (name: string, fn: () => Promise<Result>) => {
    const res = await run(name, fn);
    void reload();
    return res.ok;
  };

  const names = new Map(members.map((m) => [m.id, m.name]));
  if (!data) return <ErrorBanner message={loadError} />;

  return (
    <View>
      <ErrorBanner message={error ?? loadError} />

      {/* Subtasks are one level deep, so a subtask doesn't offer its own. */}
      {!task.parent_id && (editable || data.subtasks.length > 0) ? (
        <>
          <SectionHeader>
            {data.subtasks.length
              ? `Subtasks · ${data.subtasks.filter((s) => s.status === 'done').length} of ${data.subtasks.length}`
              : 'Subtasks'}
          </SectionHeader>
          {data.subtasks.map((s) => (
            <Row
              key={s.id}
              title={s.title}
              detail={isTaskStatus(s.status) ? STATUS_LABELS[s.status] : s.status}
              onPress={() => router.push({ pathname: '/task/[id]', params: { id: s.id } })}
            />
          ))}
          {editable ? (
            <AddLine label="Add a subtask" placeholder="Break it down" busy={busy === 'subtask'} onAdd={(t) => act('subtask', () => addSubtask(task, t, userId))} />
          ) : null}
        </>
      ) : null}

      {editable || data.checklist.length > 0 ? (
        <>
          <SectionHeader>
            {data.checklist.length
              ? `Checklist · ${data.checklist.filter((i) => i.is_completed).length} of ${data.checklist.length}`
              : 'Checklist'}
          </SectionHeader>
          {data.checklist.map((i) => (
            <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Checkbox
                label={i.title}
                checked={i.is_completed}
                onPress={editable ? () => void act(i.id, () => setChecklistItem(i.id, !i.is_completed)) : undefined}
              />
              {editable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${i.title}`}
                  hitSlop={10}
                  onPress={() => void act(i.id, () => deleteChecklistItem(i.id))}
                  style={{ padding: space.sm }}>
                  <Text style={{ color: c.textMuted, fontSize: 16 }}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          {editable ? (
            <AddLine label="Add a checklist item" placeholder="One small step" busy={busy === 'check'} onAdd={(t) => act('check', () => addChecklistItem(task.id, t))} />
          ) : null}
        </>
      ) : null}

      <SectionHeader>{data.comments.length ? `Comments · ${data.comments.length}` : 'Comments'}</SectionHeader>
      {data.comments.length === 0 ? <Body muted style={{ marginBottom: space.md }}>No comments yet.</Body> : null}
      {data.comments.map((m) => (
        <Card key={m.id} style={{ marginBottom: space.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: c.text, fontWeight: '600' }}>
              {m.user_id === userId ? 'You' : (m.user_id && names.get(m.user_id)) || 'Former member'}
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{now ? timeAgo(m.created_at, now) : ''}</Text>
          </View>
          <Body>{m.content}</Body>
          {m.user_id === userId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete your comment"
              hitSlop={8}
              onPress={async () => {
                if (await confirm('Delete comment?', 'It is removed for everyone.', 'Delete')) void act(m.id, () => deleteComment(m.id));
              }}
              style={{ alignSelf: 'flex-end' }}>
              <Text style={{ color: c.danger, fontSize: 13 }}>Delete</Text>
            </Pressable>
          ) : null}
        </Card>
      ))}
      {editable ? (
        <>
          <Field label="Write a comment" value={comment} onChangeText={setComment} multiline maxLength={5000} />
          <Button
            label="Post comment"
            variant="secondary"
            onPress={async () => {
              if (await act('comment', () => addComment(task, comment, userId))) setComment('');
            }}
            loading={busy === 'comment'}
            disabled={!comment.trim() || busy !== null}
          />
        </>
      ) : null}
    </View>
  );
}
