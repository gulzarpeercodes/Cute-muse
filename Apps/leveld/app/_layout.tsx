import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/providers/AuthProvider';
import { useColors } from '../src/theme';

export default function RootLayout() {
  const c = useColors();
  return (
    <AuthProvider>
      <StatusBar style="auto" />
      <Stack screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.background },
        headerStyle: { backgroundColor: c.background },
        headerTintColor: c.text,
        headerShadowVisible: false,
      }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)/login" />
        <Stack.Screen name="(auth)/register" />
        <Stack.Screen name="(auth)/forgot-password" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="goal/[id]" options={{ headerShown: true, title: 'Goal' }} />
        <Stack.Screen name="user/[username]" options={{ headerShown: true, title: 'Profile' }} />
        <Stack.Screen name="messages/[userId]" options={{ headerShown: true, title: 'Messages' }} />
        <Stack.Screen name="challenges" options={{ headerShown: true, title: 'Challenges' }} />
        <Stack.Screen name="challenge/[id]" options={{ headerShown: true, title: 'Challenge' }} />
        <Stack.Screen name="coach" options={{ headerShown: true, title: 'LEVELD Coach' }} />
        <Stack.Screen name="wrapped" options={{ headerShown: true, title: 'Year Wrapped' }} />
      </Stack>
    </AuthProvider>
  );
}
