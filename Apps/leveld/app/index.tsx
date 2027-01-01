import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '../src/providers/AuthProvider';
import { isSupabaseConfigured } from '../src/lib/supabase';
import { useColors } from '../src/theme';

// The front door: sends each person to the right place.
// No backend configured or not logged in -> login (which shows setup notice).
// Logged in but not onboarded -> onboarding. Otherwise -> the app.
export default function Index() {
  const { session, profile, loading } = useAuth();
  const c = useColors();

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.background }}>
        <ActivityIndicator color={c.text} />
      </View>
    );
  }
  if (!isSupabaseConfigured || !session) return <Redirect href="/(auth)/login" />;
  if (!profile || !profile.onboarded) return <Redirect href="/onboarding" />;
  return <Redirect href="/(tabs)" />;
}
