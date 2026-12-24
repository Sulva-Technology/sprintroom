import { router } from 'expo-router';
import { useState } from 'react';

import { createWorkspace } from '@/api/workspaces';
import { Button, ErrorBanner, Field, Screen } from '@/components/ui';
import { useAction } from '@/lib/use-action';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

export default function NewWorkspace() {
  const userId = useUserId();
  const { switchWorkspace, reload } = useWorkspace();
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();

  const save = async () => {
    const res = await run('save', () => createWorkspace(name, userId));
    if (!res.ok) return;
    switchWorkspace(res.data);
    await reload();
    router.dismissTo('/');
  };

  return (
    <Screen edges={[]}>
      <ErrorBanner message={error} />
      <Field label="Workspace name" value={name} onChangeText={setName} autoFocus maxLength={100} placeholder="Your company or team" />
      <Button label="Create workspace" onPress={save} loading={busy !== null} disabled={!name.trim()} />
    </Screen>
  );
}
