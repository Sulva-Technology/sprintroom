import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, Text, View } from 'react-native';

import { getCurrentCycle } from '@/api/cycles';
import {
  assignOwner,
  deleteTask,
  getTask,
  listMembers,
  markBlocked,
  updateTaskFields,
  updateTaskStatus,
  type Member,
} from '@/api/tasks';
import { Body, Button, Card, Chip, ChipRow, ErrorBanner, Field, Loading, Screen, SectionHeader } from '@/components/ui';
import { TaskExtras } from '@/components/task-extras';
import { deadlineShortcuts } from '@/core/dates';
import {
  dateKeyInTimeZone,
  describeDeadline,
  isTaskPriority,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { confirm } from '@/lib/confirm';
import { useData } from '@/lib/use-data';
import { priorityColor, space, statusColor, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

export default function TaskDetail() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const userId = useUserId();
  const { memberships, profile, activeWorkspaceId, switchWorkspace } = useWorkspace();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  // Drafts are null until the user edits, so the fields show live server values.
  const [titleDraft, setTitle] = useState<string | null>(null);
  const [descriptionDraft, setDescription] = useState<string | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [askingBlock, setAskingBlock] = useState(false);
  const [deadlineEdit, setDeadlineDraft] = useState<string | null>(null);

  const { data: task, error: loadError, loading, refreshing, reload, setData } = useData(
    `task:${id}`,
    () => getTask(id)
  );

  useEffect(() => {
    if (!task?.workspace_id) return;
    void listMembers(task.workspace_id).then((res) => res.ok && setMembers(res.data));
  }, [task?.workspace_id]);

  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone);
  const { data: cycle } = useData(task?.workspace_id ? `task-cycle:${task.workspace_id}:${todayKey}` : null, () =>
    getCurrentCycle(task?.workspace_id as string, todayKey),
  );

  if (loading && !task) return <Loading />;
  if (!task) {
    return (
      <Screen edges={[]}>
        <ErrorBanner message={loadError ?? 'Task not found'} />
      </Screen>
    );
  }

  const title = titleDraft ?? task.title;
  const description = descriptionDraft ?? task.description ?? '';
  const deadlineDraft = deadlineEdit ?? (task.deadline ? task.deadline.slice(0, 10) : '');
  const role = memberships.find((m) => m.workspaceId === task.workspace_id)?.role;
  const editable = canEdit(role);
  const owner = members.find((m) => m.id === task.owner_id);

  const run = async (name: string, fn: () => Promise<{ ok: boolean; error?: string }>, optimistic?: () => void) => {
    setBusy(name);
    setError(null);
    optimistic?.();
    const res = await fn();
    setBusy(null);
    if (!res.ok) {
      setError(res.error ?? 'Something went wrong');
      void reload();
      return false;
    }
    void Haptics.selectionAsync();
    return true;
  };

  const setStatus = (status: TaskStatus) => {
    if (status === task.status) return;
    if (status === 'blocked') {
      setAskingBlock(true);
      return;
    }
    void run('status', () => updateTaskStatus(task.id, status), () => setData({ ...task, status }));
  };

  const confirmBlocked = async () => {
    const ok = await run('blocked', () => markBlocked(task.id, blockReason), () =>
      setData({ ...task, status: 'blocked', blocked_reason: blockReason.trim() }),
    );
    if (ok) {
      setAskingBlock(false);
      setBlockReason('');
    }
  };

  const setPriority = (priority: TaskPriority) =>
    run('priority', () => updateTaskFields(task.id, { priority }), () => setData({ ...task, priority }));

  const setOwner = (ownerId: string | null) =>
    run('owner', () => assignOwner(task.id, ownerId), () => setData({ ...task, owner_id: ownerId }));

  const saveDeadline = async (value: string) => {
    const ok = await run('deadline', () => updateTaskFields(task.id, { deadline: value || null }));
    if (ok) {
      setDeadlineDraft(null);
      void reload();
    }
  };

  const saveText = async () => {
    const ok = await run('text', () => updateTaskFields(task.id, { title, description: description || null }));
    if (ok) {
      setData({ ...task, title: title.trim(), description: description.trim() || null });
      setTitle(null);
      setDescription(null);
    }
  };

  const remove = async () => {
    if (!(await confirm('Delete task?', `"${task.title}" will be removed for everyone.`, 'Delete'))) return;
    if (await run('delete', () => deleteTask(task.id))) router.back();
  };

  const setCycle = (cycle_id: string | null) =>
    run('cycle', () => updateTaskFields(task.id, { cycle_id }), () => setData({ ...task, cycle_id }));

  const startFocus = () => {
    // Focus sessions are filed under the active workspace; follow the task's.
    if (task.workspace_id && task.workspace_id !== activeWorkspaceId) switchWorkspace(task.workspace_id);
    router.push({ pathname: '/focus', params: { taskId: task.id } });
  };

  const textDirty = title.trim() !== task.title || (description || '') !== (task.description ?? '');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: task.project_name ?? 'Task' }} />
      <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
        <ErrorBanner message={error} />

        {editable ? (
          <>
            <Field label="Title" value={title} onChangeText={setTitle} maxLength={500} />
            <Field label="Notes" value={description} onChangeText={setDescription} multiline placeholder="Add context for your team" />
            {textDirty ? <Button label="Save changes" onPress={saveText} loading={busy === 'text'} style={{ marginBottom: space.md }} /> : null}
          </>
        ) : (
          <Card>
            <Text style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>{task.title}</Text>
            {task.description ? <Body muted style={{ marginTop: space.sm }}>{task.description}</Body> : null}
          </Card>
        )}

        {task.status === 'blocked' && task.blocked_reason ? (
          <Card style={{ backgroundColor: c.dangerSoft, borderColor: c.dangerSoft, marginTop: space.sm }}>
            <Text style={{ color: c.danger, fontWeight: '600' }}>Blocked</Text>
            <Text style={{ color: c.text }}>{task.blocked_reason}</Text>
          </Card>
        ) : null}

        <SectionHeader>Status</SectionHeader>
        <ChipRow>
          {TASK_STATUSES.map((s) => {
            const tone = statusColor(s, c);
            return (
              <Chip
                key={s}
                label={STATUS_LABELS[s]}
                selected={task.status === s}
                color={tone.fg}
                background={tone.bg}
                onPress={editable ? () => setStatus(s) : undefined}
              />
            );
          })}
        </ChipRow>
        {askingBlock ? (
          <Card style={{ marginTop: space.sm }}>
            <Field
              label="What's blocking this?"
              value={blockReason}
              onChangeText={setBlockReason}
              autoFocus
              placeholder="Waiting on design review"
              maxLength={2000}
            />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Cancel" variant="secondary" onPress={() => setAskingBlock(false)} style={{ flex: 1 }} />
              <Button
                label="Mark blocked"
                variant="danger"
                onPress={confirmBlocked}
                disabled={!blockReason.trim()}
                loading={busy === 'blocked'}
                style={{ flex: 1 }}
              />
            </View>
          </Card>
        ) : null}

        <SectionHeader>Priority</SectionHeader>
        <ChipRow>
          {TASK_PRIORITIES.map((p) => (
            <Chip
              key={p}
              label={PRIORITY_LABELS[p]}
              selected={(isTaskPriority(task.priority) ? task.priority : 'medium') === p}
              color={priorityColor(p, c)}
              onPress={editable ? () => void setPriority(p) : undefined}
            />
          ))}
        </ChipRow>

        <SectionHeader>Owner</SectionHeader>
        <ChipRow>
          <Chip label="Unassigned" selected={!task.owner_id} onPress={editable ? () => void setOwner(null) : undefined} />
          {members.map((m) => (
            <Chip
              key={m.id}
              label={m.id === userId ? 'Me' : m.name}
              selected={task.owner_id === m.id}
              onPress={editable ? () => void setOwner(m.id) : undefined}
            />
          ))}
        </ChipRow>
        {!editable && owner ? <Body muted>{owner.name}</Body> : null}

        <SectionHeader right={<Text style={{ color: c.textMuted }}>{describeDeadline(task.deadline, todayKey) ?? 'No deadline'}</Text>}>
          Deadline
        </SectionHeader>
        {editable ? (
          <>
            <ChipRow>
              {deadlineShortcuts(todayKey).map((d) => (
                <Chip
                  key={d.label}
                  label={d.label}
                  selected={deadlineDraft === d.value}
                  onPress={() => {
                    setDeadlineDraft(d.value);
                    void saveDeadline(d.value);
                  }}
                />
              ))}
              <Chip
                label="Clear"
                onPress={() => {
                  setDeadlineDraft('');
                  void saveDeadline('');
                }}
              />
            </ChipRow>
            <Field
              label="Or a date (YYYY-MM-DD)"
              value={deadlineDraft}
              onChangeText={setDeadlineDraft}
              onEndEditing={() => {
                if (deadlineDraft !== (task.deadline?.slice(0, 10) ?? '')) void saveDeadline(deadlineDraft);
              }}
              placeholder="2026-12-31"
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </>
        ) : null}

        {cycle ? (
          <>
            <SectionHeader>{cycle.name}</SectionHeader>
            <ChipRow>
              <Chip
                label="This cycle"
                selected={task.cycle_id === cycle.id}
                onPress={editable ? () => void setCycle(cycle.id) : undefined}
              />
              <Chip
                label="Not in it"
                selected={task.cycle_id !== cycle.id}
                onPress={editable && task.cycle_id === cycle.id ? () => void setCycle(null) : undefined}
              />
            </ChipRow>
          </>
        ) : null}

        <Body muted style={{ marginTop: space.md }}>
          {task.completed_pomodoros ?? 0} focus session{task.completed_pomodoros === 1 ? '' : 's'} logged
        </Body>

        {editable ? (
          <>
            <Button label="Start focus session" onPress={startFocus} style={{ marginTop: space.lg }} />
            <Button
              label="Set an alarm for this"
              variant="secondary"
              onPress={() => router.push({ pathname: '/alarm/edit', params: { taskId: task.id } })}
              style={{ marginTop: space.sm }}
            />
            {task.status !== 'done' ? (
              <Button
                label="Mark done"
                variant="secondary"
                onPress={() => setStatus('done')}
                loading={busy === 'status'}
                style={{ marginTop: space.sm }}
              />
            ) : null}
          </>
        ) : (
          <Body muted style={{ marginTop: space.lg }}>
            You have view-only access in this workspace.
          </Body>
        )}

        <TaskExtras task={task} members={members} editable={editable} />

        {editable ? (
          <Button label="Delete task" variant="ghost" onPress={remove} loading={busy === 'delete'} style={{ marginTop: space.xl }} />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
