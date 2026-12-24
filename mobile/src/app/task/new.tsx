import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { createTask, listMembers, listProjects, type Member, type Project } from '@/api/tasks';
import { Button, Chip, ChipRow, Empty, ErrorBanner, Field, Loading, Screen, SectionHeader } from '@/components/ui';
import { deadlineShortcuts } from '@/core/dates';
import {
  dateKeyInTimeZone,
  pickDefaultProjectId,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  type TaskPriority,
  type TaskStatus,
} from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { priorityColor, space, useColors } from '@/lib/theme';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

const NEW_TASK_STATUSES: TaskStatus[] = ['backlog', 'today', 'doing'];

export default function NewTask() {
  const c = useColors();
  const params = useLocalSearchParams<{ projectId?: string }>();
  const userId = useUserId();
  const { activeWorkspaceId, activeWorkspace, profile } = useWorkspace();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [projectId, setProjectId] = useState<string | undefined>(params.projectId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('today');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [ownerId, setOwnerId] = useState<string | null>(userId);
  const [deadline, setDeadline] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    void listProjects(activeWorkspaceId).then((res) => {
      if (!res.ok) {
        setError(res.error);
        setProjects([]);
        return;
      }
      setProjects(res.data);
      setProjectId((current) => current ?? pickDefaultProjectId(res.data));
    });
    void listMembers(activeWorkspaceId).then((res) => res.ok && setMembers(res.data));
  }, [activeWorkspaceId]);

  if (!canEdit(activeWorkspace?.role)) {
    return (
      <Screen edges={[]}>
        <Empty title="View-only workspace" body="Viewers can't create tasks here." />
      </Screen>
    );
  }
  if (projects === null) return <Loading />;
  if (projects.length === 0) {
    return (
      <Screen edges={[]}>
        <ErrorBanner message={error} />
        <Empty title="No projects yet" body="Tasks live in projects. Create the first one." />
        <Button label="New project" onPress={() => router.replace('/project/edit')} />
      </Screen>
    );
  }

  const todayKey = dateKeyInTimeZone(new Date(), profile?.timezone);

  const save = async () => {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    const res = await createTask(
      { projectId, title, description, status, priority, ownerId, deadline: deadline || undefined },
      userId,
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['bottom']}>
        <ErrorBanner message={error} />
        <Field label="Title" value={title} onChangeText={setTitle} autoFocus maxLength={200} placeholder="What needs doing?" />
        <Field label="Notes" value={description} onChangeText={setDescription} multiline />

        <SectionHeader>Project</SectionHeader>
        <ChipRow>
          {projects.map((p) => (
            <Chip key={p.id} label={p.name} selected={projectId === p.id} onPress={() => setProjectId(p.id)} />
          ))}
        </ChipRow>

        <SectionHeader>Status</SectionHeader>
        <ChipRow>
          {NEW_TASK_STATUSES.map((s) => (
            <Chip key={s} label={STATUS_LABELS[s]} selected={status === s} onPress={() => setStatus(s)} />
          ))}
        </ChipRow>

        <SectionHeader>Priority</SectionHeader>
        <ChipRow>
          {TASK_PRIORITIES.map((p) => (
            <Chip key={p} label={PRIORITY_LABELS[p]} color={priorityColor(p, c)} selected={priority === p} onPress={() => setPriority(p)} />
          ))}
        </ChipRow>

        <SectionHeader>Owner</SectionHeader>
        <ChipRow>
          <Chip label="Unassigned" selected={ownerId === null} onPress={() => setOwnerId(null)} />
          {members.map((m) => (
            <Chip key={m.id} label={m.id === userId ? 'Me' : m.name} selected={ownerId === m.id} onPress={() => setOwnerId(m.id)} />
          ))}
        </ChipRow>

        <SectionHeader>Deadline</SectionHeader>
        <ChipRow>
          <Chip label="None" selected={!deadline} onPress={() => setDeadline('')} />
          {deadlineShortcuts(todayKey).map((d) => (
            <Chip key={d.label} label={d.label} selected={deadline === d.value} onPress={() => setDeadline(d.value)} />
          ))}
        </ChipRow>
        <Field
          label="Or a date (YYYY-MM-DD)"
          value={deadline}
          onChangeText={setDeadline}
          placeholder="2026-12-31"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
        />

        <Button label="Create task" onPress={save} loading={busy} disabled={!title.trim() || !projectId} style={{ marginTop: space.md }} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
