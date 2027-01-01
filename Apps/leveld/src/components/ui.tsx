import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput,
  View, type TextInputProps,
} from 'react-native';
import { radius, spacing, useColors } from '../theme';
import { isSupabaseConfigured } from '../lib/supabase';
import { useRouter } from 'expo-router';

export function Screen({ children, scroll = true }: { children: React.ReactNode; scroll?: boolean }) {
  const c = useColors();
  const inner = <View style={styles.screenInner}>{children}</View>;
  return scroll
    ? <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={{ flexGrow: 1 }}>{inner}</ScrollView>
    : <View style={[styles.screenInner, { backgroundColor: c.background, flex: 1 }]}>{children}</View>;
}

export function Title({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <Text style={[styles.title, { color: c.text }]}>{children}</Text>;
}

export function Subtitle({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <Text style={[styles.subtitle, { color: c.muted }]}>{children}</Text>;
}

export function Button({
  label, onPress, variant = 'primary', loading = false, disabled = false,
}: {
  label: string; onPress: () => void; variant?: 'primary' | 'ghost' | 'danger';
  loading?: boolean; disabled?: boolean;
}) {
  const c = useColors();
  const bg = variant === 'primary' ? c.accent : 'transparent';
  const fg = variant === 'primary' ? c.onAccent : variant === 'danger' ? c.danger : c.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: variant === 'ghost' ? c.border : bg, opacity: pressed || disabled ? 0.6 : 1 },
      ]}
    >
      {loading
        ? <ActivityIndicator color={fg} />
        : <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function TextField(props: TextInputProps & { label: string }) {
  const c = useColors();
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={[styles.label, { color: c.muted }]}>{label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        {...rest}
        style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }, style]}
      />
    </View>
  );
}

export function ProgressBar({ percent }: { percent: number }) {
  const c = useColors();
  const clamped = Math.max(0, Math.min(100, percent));
  const anim = useRef(new Animated.Value(clamped)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: clamped, duration: 450, useNativeDriver: false }).start();
  }, [anim, clamped]);
  const width = anim.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] });
  return (
    <View style={[styles.track, { backgroundColor: c.border }]}>
      <Animated.View style={[styles.fill, { backgroundColor: c.accentSoft, width }]} />
    </View>
  );
}

export function SectionHeading({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <Text style={[styles.heading, { color: c.text }]}>{children}</Text>;
}

// One tappable row used for menus (Profile, Goals) so advanced features
// stay one tap away without crowding the tab bar.
export function MenuRow({ title, subtitle, onPress }: {
  title: string; subtitle?: string; onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.menuRow, {
        backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.7 : 1,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.menuTitle, { color: c.text }]}>{title}</Text>
        {subtitle ? <Text style={{ color: c.muted, fontSize: 13 }}>{subtitle}</Text> : null}
      </View>
      <Text style={{ color: c.muted, fontSize: 18 }}>›</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, {
        backgroundColor: selected ? c.accent : c.surface,
        borderColor: selected ? c.accent : c.border,
      }]}
    >
      <Text style={{ color: selected ? c.onAccent : c.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function EmptyState({ title, body, actionLabel, onAction }: {
  title: string; body: string; actionLabel?: string; onAction?: () => void;
}) {
  const c = useColors();
  return (
    <View style={[styles.empty, { borderColor: c.border }]}>
      <Text style={[styles.emptyTitle, { color: c.text, textAlign: 'center' }]}>{title}</Text>
      <Text style={{ color: c.muted, textAlign: 'center', lineHeight: 20 }}>{body}</Text>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          style={({ pressed }) => [styles.emptyButton, { backgroundColor: c.accent, opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={{ color: c.onAccent, fontWeight: '700' }}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  const c = useColors();
  if (!message) return null;
  return <Text style={{ color: c.danger, marginBottom: spacing.md }}>{message}</Text>;
}

// Shown instead of a working screen when .env has no real Supabase values,
// so the app never pretends the backend is connected when it is not.
export function ConfigNotice() {
  const c = useColors();
  if (isSupabaseConfigured) return null;
  return (
    <View style={[styles.notice, { borderColor: c.border, backgroundColor: c.surface }]}>
      <Text style={[styles.emptyTitle, { color: c.text }]}>Backend not configured yet</Text>
      <Text style={{ color: c.muted }}>
        LEVELD needs your free Supabase project before login and data can work.
        Follow the setup steps in README.md: create a Supabase project, run
        supabase/schema.sql, then copy your URL and anon key into .env and restart.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screenInner: { padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.md, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 21 },
  button: {
    borderRadius: radius.md, borderWidth: 1, paddingVertical: 14,
    alignItems: 'center', marginBottom: spacing.sm,
  },
  buttonText: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  label: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.md, padding: spacing.lg, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: 6 },
  heading: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3, marginTop: spacing.sm },
  menuRow: {
    borderWidth: 1, borderRadius: radius.md, padding: spacing.md,
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
  },
  menuTitle: { fontSize: 16, fontWeight: '700' },
  emptyButton: { borderRadius: radius.md, paddingHorizontal: 18, paddingVertical: 12, marginTop: spacing.sm },
});

// A clear way back on every screen that isn't a main tab. If there is
// no screen to go back to (e.g. the app opened straight here), it goes
// to the fallback instead of leaving the user stuck.
export function BackButton({ label = 'Back', fallback = '/(tabs)' }: {
  label?: string; fallback?: string;
}) {
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace(fallback as never);
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={12}
      style={({ pressed }) => ({
        alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center',
        gap: 6, paddingVertical: 6, opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>‹</Text>
      <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}
