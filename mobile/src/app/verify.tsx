import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { confirmSignUp, resendSignUpCode } from '@/api/auth';
import { Body, Button, ErrorBanner, Field, Screen } from '@/components/ui';
import { isCompleteCode, normalizeCode } from '@/core/auth';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';

/** Confirm a new account with the code from the email, without leaving the app. */
export default function Verify() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useAction();

  const resend = async () => {
    setResent(false);
    const res = await run('resend', () => resendSignUpCode(email));
    if (res.ok) setResent(true);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <Body style={{ marginBottom: space.lg }}>We sent a code to {email}. Enter it here to finish.</Body>
        <ErrorBanner message={error} />
        <Field
          label="Code"
          value={code}
          onChangeText={(t) => setCode(normalizeCode(t))}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoFocus
        />
        <Button
          label="Confirm email"
          onPress={() => void run('confirm', () => confirmSignUp(email, code))}
          loading={busy === 'confirm'}
          disabled={!isCompleteCode(code) || busy !== null}
        />
        <Button label="Send a new code" variant="ghost" onPress={resend} loading={busy === 'resend'} disabled={busy !== null} style={{ marginTop: space.sm }} />
        {resent ? <Body muted>Sent. The newest code is the one that works.</Body> : null}
        <Body muted style={{ marginTop: space.md }}>
          Nothing in your inbox or spam? This email may already have an account.
        </Body>
        <Button label="Go to sign in" variant="secondary" onPress={() => router.replace('/sign-in')} style={{ marginTop: space.md }} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
