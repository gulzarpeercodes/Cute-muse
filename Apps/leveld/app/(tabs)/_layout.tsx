import React from 'react';
import { Pressable, Text, View, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useColors } from '../../src/theme';

function TabIcon({ symbol, color }: { symbol: string; color: ColorValue }) {
  return <Text style={{ color, fontSize: 18, fontWeight: '700' }}>{symbol}</Text>;
}

// Four main sections only. Rewards, Social and Progress (analytics) stay
// in the tab navigator with href: null so their routes keep working, but
// they are reached from Profile instead of crowding the tab bar.
export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accentSoft,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.background, borderTopColor: c.border },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: ({ color }) => <TabIcon symbol="⌂" color={color} /> }} />
      <Tabs.Screen name="goals" options={{ title: 'Goals', tabBarIcon: ({ color }) => <TabIcon symbol="◎" color={color} /> }} />
      <Tabs.Screen
        name="create"
        options={{
          title: 'Create',
          tabBarButton: ({ onPress, accessibilityState }) => (
            <Pressable
              onPress={onPress}
              accessibilityState={accessibilityState}
              accessibilityLabel="Create a goal"
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  width: 52, height: 52, borderRadius: 26, marginTop: -18,
                  backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center',
                  borderWidth: 3, borderColor: c.background,
                }}
              >
                <Text style={{ color: c.onAccent, fontSize: 28, fontWeight: '700', lineHeight: 30 }}>+</Text>
              </View>
              <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600', marginTop: 2 }}>Create</Text>
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color }) => <TabIcon symbol="○" color={color} /> }} />
      {/* Reached from Profile / Goals menus, not the tab bar. */}
      <Tabs.Screen name="rewards" options={{ title: 'Rewards', href: null }} />
      <Tabs.Screen name="social" options={{ title: 'Social', href: null }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', href: null }} />
    </Tabs>
  );
}
