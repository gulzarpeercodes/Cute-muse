import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { signIn } from '../../src/services/auth';
import { isSupabaseConfigured } from '../../src/lib/supabase';
import { Button, ConfigNotice, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing, useColors } from '../../src/theme';

export default function Login() {
  const router = useRouter();
  const c = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onLogin() {
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setLoading(true); setError(null);
    try {
      await signIn(email, password);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Login failed. Try again.');
    } finally { setLoading(false); }
  }

  return (
    <Screen>
      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Title>LEVELD</Title>
        <Subtitle>Your Life. Your Level.</Subtitle>
      </View>
      <ConfigNotice />
      <ErrorText message={error} />
      <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
      <TextField label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="Your password" />
      <Button label="Log in" onPress={onLogin} loading={loading} disabled={!isSupabaseConfigured} />
      <Button label="Create account" variant="ghost" onPress={() => router.push('/(auth)/register')} />
      <Text
        onPress={() => router.push('/(auth)/forgot-password')}
        style={{ color: c.muted, textAlign: 'center', marginTop: spacing.sm }}
      >
        Forgot password?
      </Text>
    </Screen>
  );
}
