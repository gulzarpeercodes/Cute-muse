import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { sendPasswordReset } from '../../src/services/auth';
import { isSupabaseConfigured } from '../../src/lib/supabase';
import { Button, ConfigNotice, ErrorText, Screen, Subtitle, TextField, Title } from '../../src/components/ui';
import { spacing } from '../../src/theme';

export default function ForgotPassword() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSend() {
    if (!email.trim()) { setError('Enter your email.'); return; }
    setLoading(true); setError(null);
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send reset email.');
    } finally { setLoading(false); }
  }

  return (
    <Screen>
      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Title>Reset password</Title>
        <Subtitle>We will email you a link to set a new password.</Subtitle>
      </View>
      <ConfigNotice />
      <ErrorText message={error} />
      {sent ? <Subtitle>Reset email sent. Check your inbox, then come back and log in.</Subtitle> : null}
      <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" />
      <Button label="Send reset email" onPress={onSend} loading={loading} disabled={!isSupabaseConfigured} />
      <Button label="Back to login" variant="ghost" onPress={() => router.canGoBack() ? router.back() : router.replace('/(auth)/login')} />
    </Screen>
  );
}
