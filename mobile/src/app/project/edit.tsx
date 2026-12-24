import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { deleteProject, getProject, saveProject } from '@/api/projects';
import { Button, ErrorBanner, Field, Loading, Screen } from '@/components/ui';
import { isAdmin } from '@/core/members';
import { confirm } from '@/lib/confirm';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

/** Creates a project, or edits the one in `?id=`. */
export default function EditProject() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const userId = useUserId();
  const { activeWorkspaceId, memberships } = useWorkspace();
  const [nameDraft, setName] = useState<string | null>(null);
  const [descriptionDraft, setDescription] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const { data: project, error: loadError } = useData(id ? `project-edit:${id}` : null, () => getProject(id as string));

  if (id && !project && !loadError) return <Loading />;
  const name = nameDraft ?? project?.name ?? '';
  const description = descriptionDraft ?? project?.description ?? '';
  const workspaceId = project?.workspace_id ?? activeWorkspaceId;
  const role = memberships.find((m) => m.workspaceId === workspaceId)?.role;

  const save = async () => {
    if (!workspaceId) return;
    const res = await run('save', () => saveProject({ id, workspaceId, name, description }, userId));
    if (!res.ok) return;
    if (id) router.back();
    else router.replace({ pathname: '/project/[id]', params: { id: res.data } });
  };

  const remove = async () => {
    if (!id || !(await confirm(`Delete ${name}?`, 'All of its tasks and comments are deleted for everyone.', 'Delete'))) return;
    if ((await run('delete', () => deleteProject(id))).ok) router.dismissTo('/projects');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: id ? 'Edit project' : 'New project' }} />
      <Screen edges={[]}>
        <ErrorBanner message={error ?? loadError} />
        <Field label="Name" value={name} onChangeText={setName} autoFocus={!id} maxLength={100} />
        <Field label="What is it for?" value={description} onChangeText={setDescription} multiline maxLength={500} />
        <Button
          label={id ? 'Save' : 'Create project'}
          onPress={save}
          loading={busy === 'save'}
          disabled={!name.trim() || busy !== null || Boolean(loadError)}
        />
        {id && isAdmin(role) ? (
          <Button label="Delete project" variant="danger" onPress={remove} loading={busy === 'delete'} style={{ marginTop: space.xl }} />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
