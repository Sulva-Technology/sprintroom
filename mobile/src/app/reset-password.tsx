import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { createPasswordReset, requestPasswordReset } from '@/api/auth';
import { Body, Button, ErrorBanner, Field, Screen } from '@/components/ui';
import { isCompleteCode, isEmail, normalizeCode, passwordProblem } from '@/core/auth';
import { space } from '@/lib/theme';
import { useAction } from '@/lib/use-action';

/** Forgot password: email → code + new password → signed in. All on one screen. */
export default function ResetPassword() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction();
  const reset = useRef<ReturnType<typeof createPasswordReset> | null>(null);

  const send = async () => {
    if (!isEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }
    const res = await run('send', () => requestPasswordReset(email));
    if (!res.ok) return;
    reset.current = createPasswordReset(email);
    setCode('');
    setSent(true);
  };

  const save = async () => {
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    // Success signs in, which opens the app.
    await run('save', () => reset.current!(code, password));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <ErrorBanner message={error} />
        {!sent ? (
          <>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
            />
            <Button label="Email me a code" onPress={send} loading={busy === 'send'} disabled={!email} />
          </>
        ) : (
          <>
            <Body style={{ marginBottom: space.lg }}>If {email.trim()} has an account, a code is on its way.</Body>
            <Field
              label="Code"
              value={code}
              onChangeText={(t) => setCode(normalizeCode(t))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
            />
            <Field
              label="New password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
            />
            <Button label="Save and sign in" onPress={save} loading={busy === 'save'} disabled={!isCompleteCode(code) || !password || busy !== null} />
            <Button label="Send a new code" variant="ghost" onPress={send} loading={busy === 'send'} disabled={busy !== null} style={{ marginTop: space.sm }} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
