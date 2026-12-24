import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { signUp } from '@/api/auth';
import { Body, Button, ErrorBanner, Field, Screen } from '@/components/ui';
import { isEmail, passwordProblem } from '@/core/auth';
import { useAction } from '@/lib/use-action';

export default function SignUp() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, setError, run } = useAction();

  const submit = async () => {
    const problem = isEmail(email) ? passwordProblem(password) : 'Enter a valid email address.';
    if (problem) {
      setError(problem);
      return;
    }
    const res = await run('signup', () => signUp(fullName, email, password));
    // Without email confirmation there is already a session and the app opens by itself.
    if (res.ok && res.data.needsCode) router.replace({ pathname: '/verify', params: { email } });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <ErrorBanner message={error} />
        <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
        />
        <Body muted style={{ marginBottom: 16 }}>
          Invited by a teammate? Sign up with the email they invited and you join their workspace automatically.
        </Body>
        <Button
          label="Create account"
          onPress={submit}
          loading={busy !== null}
          disabled={!email || !password || !fullName.trim()}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}
