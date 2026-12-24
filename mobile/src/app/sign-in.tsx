import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { Body, Button, ErrorBanner, Field, Screen, Title } from '@/components/ui';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { space, useColors } from '@/lib/theme';

export default function SignIn() {
  const c = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    isSupabaseConfigured ? null : 'This build is missing its Supabase settings. See mobile/README.md.',
  );

  const signIn = async () => {
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    // On success the auth listener flips the guard and opens the app.
    if (authError?.code === 'email_not_confirmed') router.push({ pathname: '/verify', params: { email: email.trim() } });
    else if (authError) setError(authError.message);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen contentStyle={styles.content}>
        <View style={styles.logoWrap}>
          <Image source={require('@/assets/images/icon.png')} style={styles.logo} accessibilityLabel="SprintRoom" />
        </View>
        <Title subtitle="Plan the week. Protect the focus. Clear the blockers.">SprintRoom</Title>
        <ErrorBanner message={error} />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          placeholder="you@company.com"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={signIn}
          returnKeyType="go"
        />
        <Button label="Sign in" onPress={signIn} loading={busy} disabled={!email || !password} />
        <Button
          label="Forgot password?"
          variant="ghost"
          onPress={() => router.push({ pathname: '/reset-password', params: { email: email.trim() } })}
          style={{ marginTop: space.sm }}
        />
        <View style={styles.footer}>
          <Body muted>New to SprintRoom? </Body>
          <Link href="/sign-up" style={{ color: c.primary, fontWeight: '600', fontSize: 15 }}>
            Create an account
          </Link>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center' },
  logoWrap: { alignItems: 'flex-start', marginBottom: space.lg },
  logo: { width: 64, height: 64, borderRadius: 16 },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: space.xl, flexWrap: 'wrap' },
});
