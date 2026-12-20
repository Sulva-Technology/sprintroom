import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';

import { Body, Button, Card, ErrorBanner, Field, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';

const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '');

export default function SignUp() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const signUp = async () => {
    if (password.length < 6) {
      setError('Use at least 6 characters for your password.');
      return;
    }
    setBusy(true);
    setError(null);
    const normalized = email.trim().toLowerCase();
    // Same metadata as the web signup, so the profile and personal-workspace
    // triggers behave identically. The confirmation link opens the web app.
    const { data, error: authError } = await supabase.auth.signUp({
      email: normalized,
      password,
      options: {
        data: { full_name: fullName.trim() },
        ...(SITE_URL ? { emailRedirectTo: `${SITE_URL}/auth/callback?next=${encodeURIComponent('/dashboard')}` } : {}),
      },
    });
    setBusy(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    // With email confirmation on, there is no session until the link is clicked.
    if (!data.session) setSentTo(normalized);
  };

  if (sentTo) {
    return (
      <Screen edges={[]}>
        <Card>
          <Body style={{ fontWeight: '600', marginBottom: 8 }}>Check your email</Body>
          <Body muted>
            We sent a confirmation link to {sentTo}. Open it, then come back and sign in.
          </Body>
        </Card>
        <Button label="Back to sign in" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </Screen>
    );
  }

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
        <Button label="Create account" onPress={signUp} loading={busy} disabled={!email || !password || !fullName.trim()} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
