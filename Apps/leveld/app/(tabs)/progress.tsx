import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  RANGE_DAYS, addDaysTo, buildReport, dailyActivity, fetchAnalytics,
  monthBounds, rangeStats, startOfDay, streakHistory, weekBounds,
  type AnalyticsData, type RangeKey,
} from '../../src/services/analytics';
import { levelFromXp } from '../../src/lib/xp';
import {
  ATTRIBUTE_KEYS, ATTRIBUTE_LABELS, attributePercent, normalizeAttributes,
} from '../../src/lib/attributes';
import {
  BackButton, Chip, EmptyState, ErrorText, ProgressBar, Screen, Subtitle, Title,
} from '../../src/components/ui';
import { BarChart, Card, ContributionCalendar, ReportCard } from '../../src/components/Analytics';
import { radius, spacing, useColors } from '../../src/theme';

// Phase 3: analytics dashboard. Every number comes from real goals,
// goal_progress and xp_events rows (see services/analytics.ts).
export default function Progress() {
  const c = useColors();
  const { session, profile } = useAuth();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [range, setRange] = useState<RangeKey>('week');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!session) return;
    setError(null);
    fetchAnalytics(session.user.id)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your analytics.'))
      .finally(() => setLoading(false));
  }, [session]));

  const level = levelFromXp(profile?.total_xp ?? 0);
  const attributes = normalizeAttributes(profile?.attributes);

  const view = useMemo(() => {
    if (!data) return null;
    const today = startOfDay();
    const tomorrow = addDaysTo(today, 1);
    const days = RANGE_DAYS[range];
    const from = addDaysTo(today, -(days - 1));
    const stats = rangeStats(data, from, tomorrow);
    const activity = dailyActivity(data, days);
    const todayStats = rangeStats(data, today, tomorrow);

    const completedTotal = data.goals.filter((g) => g.status === 'completed').length;
    const completionPercent = data.goals.length === 0
      ? 0
      : Math.round((completedTotal / data.goals.length) * 100);

    // Bars: per-day for week/month, per-month for year.
    const activityBars = range === 'year'
      ? Array.from({ length: 12 }, (_, i) => {
          const monthStart = new Date(today.getFullYear(), today.getMonth() - (11 - i), 1);
          const monthEnd = new Date(today.getFullYear(), today.getMonth() - (10 - i), 1);
          const inMonth = activity.filter(
            (d) => d.date >= monthStart && d.date < monthEnd,
          );
          return {
            label: 'JFMAMJJASOND'[monthStart.getMonth()],
            value: inMonth.reduce((sum, d) => sum + d.entries, 0),
          };
        })
      : activity.map((d) => ({
          label: range === 'week' ? 'SMTWTFS'[d.date.getDay()] : String(d.date.getDate()),
          value: d.entries,
        }));
    const xpBars = range === 'year'
      ? Array.from({ length: 12 }, (_, i) => {
          const monthStart = new Date(today.getFullYear(), today.getMonth() - (11 - i), 1);
          const monthEnd = new Date(today.getFullYear(), today.getMonth() - (10 - i), 1);
          const inMonth = activity.filter(
            (d) => d.date >= monthStart && d.date < monthEnd,
          );
          return {
            label: 'JFMAMJJASOND'[monthStart.getMonth()],
            value: inMonth.reduce((sum, d) => sum + d.xp, 0),
          };
        })
      : activity.map((d) => ({
          label: range === 'week' ? 'SMTWTFS'[d.date.getDay()] : String(d.date.getDate()),
          value: d.xp,
        }));

    const thisWeek = weekBounds();
    const lastWeek = { from: addDaysTo(thisWeek.from, -7), to: thisWeek.from };
    const thisMonth = monthBounds();
    const lastMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastMonth = monthBounds(lastMonthDate);

    return {
      stats, todayStats, activityBars, xpBars, completionPercent,
      completedTotal,
      heatmap: dailyActivity(data, 16 * 7),
      streak: streakHistory(data),
      reports: [
        buildReport(data, 'This week', thisWeek.from, thisWeek.to),
        buildReport(data, 'Last week', lastWeek.from, lastWeek.to),
        buildReport(data, 'This month', thisMonth.from, thisMonth.to),
        buildReport(data, 'Last month', lastMonth.from, lastMonth.to),
      ],
    };
  }, [data, range]);

  const rangeLabel = range === 'week' ? 'last 7 days' : range === 'month' ? 'last 30 days' : 'last 12 months';
  const topAttribute = ATTRIBUTE_KEYS.reduce(
    (best, key) => (attributes[key] > attributes[best] ? key : best),
    ATTRIBUTE_KEYS[0],
  );

  return (
    <Screen>
      <BackButton label="Back to profile" fallback="/(tabs)/profile" />
      <Title>Progress</Title>
      <Subtitle>Your real numbers — no estimates, no fake data.</Subtitle>
      <ErrorText message={error} />
      {loading ? <ActivityIndicator color={c.text} /> : null}

      <Card>
        <Text style={{ color: c.text, fontWeight: '700' }}>
          Level {level.level} · {level.title} — {level.xpNeededForNext - level.xpIntoLevel} XP to next level
        </Text>
        <ProgressBar percent={level.progressPercent} />
        <Text style={{ color: c.muted }}>
          {profile?.total_xp ?? 0} XP total · streak {profile?.current_streak ?? 0} day
          {(profile?.current_streak ?? 0) === 1 ? '' : 's'} (best {profile?.longest_streak ?? 0})
        </Text>
      </Card>

      {view && !loading ? (
        <>
          <View style={styles.chips}>
            {(['week', 'month', 'year'] as RangeKey[]).map((key) => (
              <Chip
                key={key}
                label={key === 'week' ? 'Week' : key === 'month' ? 'Month' : 'Year'}
                selected={range === key}
                onPress={() => setRange(key)}
              />
            ))}
          </View>

          <View style={styles.grid}>
            {([
              ['XP earned', `${view.stats.xpEarned}`],
              ['Goals completed', `${view.stats.goalsCompleted}`],
              ['Active days', `${view.stats.activeDays} / ${RANGE_DAYS[range]}`],
              ['Times you did some', `${view.stats.progressEntries}`],
              ['Completion rate', `${view.completionPercent}%`],
              ['Goals done overall', `${view.completedTotal} / ${data?.goals.length ?? 0}`],
            ] as [string, string][]).map(([label, value]) => (
              <View key={label} style={[styles.stat, { backgroundColor: c.surface, borderColor: c.border }]}>
                <Text style={{ color: c.text, fontSize: 22, fontWeight: '800' }}>{value}</Text>
                <Text style={{ color: c.muted, fontSize: 12 }}>{label} · {rangeLabel}</Text>
              </View>
            ))}
          </View>

          <Card title="Today">
            {view.todayStats.progressEntries === 0 && view.todayStats.goalsCompleted === 0
              ? <Subtitle>Nothing done yet today. One small step protects your streak.</Subtitle>
              : (
                <Text style={{ color: c.text }}>
                  {view.todayStats.progressEntries} time{view.todayStats.progressEntries === 1 ? '' : 's'} you did some ·{' '}
                  {view.todayStats.goalsCompleted} goal
                  {view.todayStats.goalsCompleted === 1 ? '' : 's'} completed ·{' '}
                  {view.todayStats.xpEarned} XP earned
                </Text>
              )}
          </Card>

          <Card title={range === 'year' ? 'Activity by month' : 'Daily activity'}>
            <BarChart data={view.activityBars} unit="Each bar is a day you did some of a goal." />
          </Card>

          <Card title={range === 'year' ? 'XP by month' : 'XP per day'}>
            <BarChart data={view.xpBars} unit="XP earned from completed goals." />
          </Card>

          <Text style={[styles.heading, { color: c.text }]}>Consistency</Text>
          <Card title="Contribution calendar">
            <ContributionCalendar activity={view.heatmap} weeks={16} />
            <Subtitle>Darker squares are days you did more, or earned XP.</Subtitle>
          </Card>

          <Card title="Streak history">
            <Text style={{ color: c.text }}>
              Current {profile?.current_streak ?? 0} days · longest ever{' '}
              {Math.max(profile?.longest_streak ?? 0, view.streak.longestRun)} days ·{' '}
              {view.streak.activeDayKeys.size} active days in the last year
            </Text>
            <View style={styles.recentRow}>
              {view.streak.recentDays.map((day) => (
                <View key={day.key} style={styles.recentDay}>
                  <View style={[
                    styles.dot,
                    { backgroundColor: day.active ? c.accent : c.border },
                  ]} />
                  <Text style={{ color: c.muted, fontSize: 10 }}>{day.label}</Text>
                </View>
              ))}
            </View>
            <Subtitle>Your last 14 days. Filled dots are active days.</Subtitle>
          </Card>

          <Text style={[styles.heading, { color: c.text }]}>Attributes</Text>
          <Card>
            <Text style={{ color: c.muted }}>
              Strongest right now: {ATTRIBUTE_LABELS[topAttribute]} ({attributes[topAttribute]} pts).
              Gains below are from goals completed in the {rangeLabel}.
            </Text>
            {ATTRIBUTE_KEYS.map((key) => (
              <View key={key} style={{ gap: 4 }}>
                <View style={styles.row}>
                  <Text style={{ color: c.text, fontWeight: '600' }}>{ATTRIBUTE_LABELS[key]}</Text>
                  <Text style={{ color: c.muted }}>
                    {attributes[key]} pts
                    {view.stats.attributeGains[key] > 0
                      ? ` · +${view.stats.attributeGains[key]} this period`
                      : ''}
                  </Text>
                </View>
                <ProgressBar percent={attributePercent(attributes[key])} />
              </View>
            ))}
          </Card>

          <Text style={[styles.heading, { color: c.text }]}>Reports</Text>
          {view.reports.map((report) => (
            <Card key={report.label}>
              <ReportCard report={report} streak={profile?.current_streak ?? 0} />
            </Card>
          ))}

          {data && data.goals.length === 0 ? (
            <EmptyState
              title="No goals yet"
              body="Create your first goal and this dashboard will start filling with your real progress."
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, width: '48%', gap: 2 },
  heading: { fontSize: 20, fontWeight: '800', marginTop: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  recentRow: { flexDirection: 'row', justifyContent: 'space-between' },
  recentDay: { alignItems: 'center', gap: 4, flex: 1 },
  dot: { width: 14, height: 14, borderRadius: 7 },
});
