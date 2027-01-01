import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Share, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../src/providers/AuthProvider';
import { fetchWrapped, wrappedShareText, type WrappedData } from '../src/services/wrapped';
import { ATTRIBUTE_LABELS } from '../src/lib/attributes';
import {
  BackButton, Button, Chip, EmptyState, ErrorText, Screen, Subtitle, Title,
} from '../src/components/ui';
import { radius, spacing, useColors } from '../src/theme';

function Stat({ label, value, dark }: { label: string; value: string; dark?: boolean }) {
  const c = useColors();
  return (
    <View style={{ width: '47%' }}>
      <Text style={{
        color: dark ? c.onAccent : c.text, fontSize: 26, fontWeight: '800',
      }}>
        {value}
      </Text>
      <Text style={{ color: dark ? c.onAccent : c.muted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}

export default function Wrapped() {
  const c = useColors();
  const { session, profile } = useAuth();
  const [year, setYear] = useState(new Date().getFullYear());
  const [data, setData] = useState<WrappedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true); setError(null);
    try { setData(await fetchWrapped(session.user.id, year)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not build your Wrapped.'); }
    finally { setLoading(false); }
  }, [session, year]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const empty = data && data.progressEntries === 0 && data.goalsCompleted === 0
    && data.xpEarned === 0;

  return (
    <Screen>
      <BackButton label="Back to profile" fallback="/(tabs)/profile" />
      <Subtitle>YEAR WRAPPED</Subtitle>
      <Title>Your {year}, levelled</Title>
      <Subtitle>Built only from your real goals, progress and XP.</Subtitle>
      <ErrorText message={error} />
      {data && data.availableYears.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {data.availableYears.map((y) => (
            <Chip key={y} label={String(y)} selected={y === year} onPress={() => setYear(y)} />
          ))}
        </View>
      ) : null}
      {loading ? <ActivityIndicator color={c.text} /> : null}

      {empty && !loading ? (
        <EmptyState
          title={`Nothing recorded in ${year} yet`}
          body="Do some of a goal and your Wrapped will start building itself."
        />
      ) : null}

      {data && !empty ? (
        <>
          {/* Shareable story card */}
          <View style={[styles.story, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.onAccent, letterSpacing: 2, fontWeight: '700', fontSize: 12 }}>
              LEVELD · {data.year} WRAPPED
            </Text>
            <Text style={{ color: c.onAccent, fontSize: 40, fontWeight: '800' }}>
              Level {data.endLevel}
            </Text>
            <Text style={{ color: c.onAccent }}>
              {profile?.username ? `@${profile.username} · ` : ''}
              {data.levelsGained} level{data.levelsGained === 1 ? '' : 's'} gained this year
            </Text>
            <View style={styles.grid}>
              <Stat dark label="XP earned" value={String(data.xpEarned)} />
              <Stat dark label="Goals completed" value={String(data.goalsCompleted)} />
              <Stat dark label="Active days" value={String(data.activeDays)} />
              <Stat dark label="Longest streak" value={`${data.longestStreakInYear} days`} />
            </View>
            <Text style={{ color: c.onAccent, fontWeight: '600' }}>
              Your Life. Your Level.
            </Text>
          </View>

          <Button
            label="Share my Wrapped"
            onPress={() => Share.share({ message: wrappedShareText(data, profile?.username ?? null) })}
          />

          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={styles.grid}>
              <Stat label="Times you did some" value={String(data.progressEntries)} />
              <Stat label="Fitness goals completed" value={String(data.fitnessCompleted)} />
              {data.readingPages > 0
                ? <Stat label="Pages read" value={String(data.readingPages)} /> : null}
              {data.readingBooks > 0
                ? <Stat label="Books read" value={String(data.readingBooks)} /> : null}
            </View>
            {data.mostProductiveMonth ? (
              <Text style={{ color: c.muted }}>
                Most productive month: <Text style={{ color: c.text, fontWeight: '700' }}>
                  {data.mostProductiveMonth}
                </Text>
              </Text>
            ) : null}
            {data.biggestAchievement ? (
              <Text style={{ color: c.muted }}>
                Biggest achievement: <Text style={{ color: c.text, fontWeight: '700' }}>
                  {data.biggestAchievement}
                </Text>
              </Text>
            ) : null}
          </View>

          {data.byCategory.length > 0 ? (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ color: c.text, fontWeight: '800', fontSize: 17 }}>
                Completed by category
              </Text>
              {data.byCategory.map((row) => (
                <View key={row.category} style={styles.row}>
                  <Text style={{ color: c.text }}>{row.category}</Text>
                  <Text style={{ color: c.muted }}>{row.count}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {data.attributeGrowth.length > 0 ? (
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ color: c.text, fontWeight: '800', fontSize: 17 }}>
                Attribute growth
              </Text>
              {data.attributeGrowth.map((row) => (
                <View key={row.key} style={styles.row}>
                  <Text style={{ color: c.text }}>{ATTRIBUTE_LABELS[row.key]}</Text>
                  <Text style={{ color: c.muted }}>+{row.points}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  story: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
});
