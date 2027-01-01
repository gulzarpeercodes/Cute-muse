import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { signUp } from '../../src/services/auth';
import { isSupabaseConfigured } from '../../src/lib/supabase';
import { Button, ConfigNotice, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing } from '../../src/theme';

export default function Register() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onRegister() {
    if (!email.trim() || password.length < 6) {
      setError('Enter an email and a password of at least 6 characters.');
      return;
    }
    setLoading(true); setError(null); setNotice(null);
    try {
      const data = await signUp(email, password);
      if (data.session) {
        router.replace('/');
      } else {
        setNotice('Account created. Check your email to confirm it, then log in.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registration failed. Try again.');
    } finally { setLoading(false); }
  }

  return (
    <Screen>
      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Title>Create account</Title>
        <Subtitle>Start at Level 1. Earn your way up.</Subtitle>
      </View>
      <ConfigNotice />
      <ErrorText message={error} />
      {notice ? <Subtitle>{notice}</Subtitle> : null}
      <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
      <TextField label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 6 characters" />
      <Button label="Create account" onPress={onRegister} loading={loading} disabled={!isSupabaseConfigured} />
      <Button label="Already have an account? Log in" variant="ghost" onPress={() => router.canGoBack() ? router.back() : router.replace('/(auth)/login')} />
    </Screen>
  );
}
