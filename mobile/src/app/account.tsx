import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { changePassword, deleteMyAccount, updateFullName } from '@/api/auth';
import { Body, Button, Card, ErrorBanner, Field, Screen, SectionHeader } from '@/components/ui';
import { passwordProblem } from '@/core/auth';
import { supabase } from '@/lib/supabase';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

export default function Account() {
  const userId = useUserId();
  const { profile, reload } = useWorkspace();
  const [nameDraft, setName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState('');
  const { busy, error, setError, run } = useAction();
  const name = nameDraft ?? profile?.full_name ?? '';

  const saveName = async () => {
    if (!(await run('name', () => updateFullName(userId, name))).ok) return;
    await reload();
    setName(null);
  };

  const savePassword = async () => {
    setPasswordSaved(false);
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (!(await run('password', () => changePassword(password))).ok) return;
    setPassword('');
    setPasswordSaved(true);
  };

  const destroy = async () => {
    if (!(await run('delete', () => deleteMyAccount(profile?.avatar_url ?? null))).ok) return;
    // The server session went with the account, so only this phone needs clearing.
    await supabase.auth.signOut({ scope: 'local' });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        {!deleting ? <ErrorBanner message={error} /> : null}
        <Field label="Full name" value={name} onChangeText={setName} maxLength={100} />
        {nameDraft !== null && name.trim() !== (profile?.full_name ?? '') ? (
          <Button label="Save name" onPress={saveName} loading={busy === 'name'} disabled={!name.trim()} />
        ) : null}
        <Body muted style={{ marginTop: space.sm }}>Signed in as {profile?.email}</Body>

        <SectionHeader>Change password</SectionHeader>
        <Field
          label="New password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
        />
        <Button label="Save password" variant="secondary" onPress={savePassword} loading={busy === 'password'} disabled={!password} />
        {passwordSaved ? <Body muted style={{ marginTop: space.sm }}>Password changed.</Body> : null}

        <SectionHeader>Delete account</SectionHeader>
        <Card>
          <Body>
            Your profile, focus history, rhythms and any workspace only you use are deleted for good. Work you added to shared
            workspaces stays with the team, without your name on it.
          </Body>
          {!deleting ? (
            <Button label="Delete my account" variant="danger" onPress={() => setDeleting(true)} style={{ marginTop: space.md }} />
          ) : (
            <>
              <Field
                label="Type DELETE to confirm"
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                style={{ marginTop: space.xs }}
              />
              <ErrorBanner message={error} />
              <Button
                label="Delete my account forever"
                variant="danger"
                onPress={destroy}
                loading={busy === 'delete'}
                disabled={typed.trim().toUpperCase() !== 'DELETE'}
              />
              <Button
                label="Keep my account"
                variant="ghost"
                onPress={() => {
                  setDeleting(false);
                  setTyped('');
                }}
              />
            </>
          )}
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
