import React from 'react';
import { ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { palette, radius, spacing, useColors } from '../theme';
import { EmptyState, Subtitle } from './ui';
import type { DayActivity, Report } from '../services/analytics';
import { addDaysTo, startOfDay } from '../services/analytics';

// Phase 3 charts, built from plain Views — no chart library. Colours
// come from the Deep Sea palette in src/theme.

export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      {title ? <Text style={[styles.cardTitle, { color: c.text }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

export interface BarDatum { label: string; value: number; sublabel?: string }

/** Simple vertical bar chart. Values are shown above non-zero bars. */
export function BarChart({ data, unit }: { data: BarDatum[]; unit: string }) {
  const c = useColors();
  const max = Math.max(1, ...data.map((d) => d.value));
  const showLabels = data.length <= 12;
  return (
    <View>
      <View style={styles.bars}>
        {data.map((d, i) => (
          <View key={i} style={styles.barColumn}>
            {showLabels && d.value > 0
              ? <Text style={{ color: c.muted, fontSize: 10 }}>{d.value}</Text>
              : <Text style={{ fontSize: 10 }}> </Text>}
            <View style={[
              styles.bar,
              {
                backgroundColor: d.value > 0 ? c.accentSoft : c.border,
                height: 6 + (d.value / max) * 70,
                width: data.length > 12 ? 6 : 18,
              },
            ]} />
            {showLabels
              ? <Text style={{ color: c.muted, fontSize: 11 }}>{d.label}</Text>
              : null}
          </View>
        ))}
      </View>
      <Subtitle>{unit}</Subtitle>
    </View>
  );
}

// Contribution intensity, low → high, in Deep Sea tones.
const LIGHT_SCALE = ['#cdd3d6', palette.mist, palette.steel, palette.navy, palette.deep];
const DARK_SCALE = [palette.navy, palette.steel, palette.mist, '#a7b8c9', palette.pale];

function intensityLevel(intensity: number): number {
  if (intensity <= 0) return 0;
  if (intensity === 1) return 1;
  if (intensity <= 3) return 2;
  if (intensity <= 5) return 3;
  return 4;
}

/**
 * GitHub-style contribution calendar: columns are weeks (Monday first),
 * rows are weekdays. Shows the last `weeks` weeks, scrollable sideways.
 */
export function ContributionCalendar({
  activity, weeks = 16,
}: {
  activity: DayActivity[]; // last weeks*7 days, oldest first
  weeks?: number;
}) {
  const c = useColors();
  const scale = useColorScheme() === 'dark' ? DARK_SCALE : LIGHT_SCALE;
  const byKey = new Map(activity.map((d) => [d.key, d]));

  // Align the grid so the last column is the current week (Mon–Sun).
  const today = startOfDay();
  const mondayOffset = (today.getDay() + 6) % 7;
  const lastMonday = addDaysTo(today, -mondayOffset);
  const firstMonday = addDaysTo(lastMonday, -(weeks - 1) * 7);

  const columns = Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDaysTo(firstMonday, w * 7 + d);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const future = date.getTime() > today.getTime();
      return { key, future, intensity: byKey.get(key)?.intensity ?? 0 };
    }));

  const activeDays = activity.filter((d) => d.intensity > 0).length;

  return (
    <View style={{ gap: spacing.sm }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.heatmap}>
          {columns.map((column, w) => (
            <View key={w} style={styles.heatmapColumn}>
              {column.map((cell) => (
                <View
                  key={cell.key}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: cell.future
                        ? 'transparent'
                        : scale[intensityLevel(cell.intensity)],
                    },
                  ]}
                />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={styles.legendRow}>
        <Text style={{ color: c.muted, fontSize: 12 }}>
          {activeDays} active day{activeDays === 1 ? '' : 's'} in the last {weeks} weeks
        </Text>
        <View style={styles.legend}>
          <Text style={{ color: c.muted, fontSize: 11 }}>Less</Text>
          {scale.map((color) => (
            <View key={color} style={[styles.cell, { backgroundColor: color }]} />
          ))}
          <Text style={{ color: c.muted, fontSize: 11 }}>More</Text>
        </View>
      </View>
    </View>
  );
}

export function ReportCard({ report, streak }: { report: Report; streak: number }) {
  const c = useColors();
  if (!report.hasData) {
    return (
      <View style={{ gap: spacing.sm }}>
        <Text style={[styles.cardTitle, { color: c.text }]}>{report.label}</Text>
        <EmptyState
          title="No activity yet"
          body="Do some of a goal, or finish one, and this report will fill itself in with real numbers."
        />
      </View>
    );
  }
  const rows: [string, string][] = [
    ['Goals completed', String(report.goalsCompleted)],
    ['XP earned', `${report.xpEarned} XP`],
    ['Times you did some', `${report.progressEntries} time${report.progressEntries === 1 ? '' : 's'}`],
    ['Active days', String(report.activeDays)],
    ['Most active day', report.mostActiveWeekday ?? '—'],
    ['Best category', report.bestCategory ?? '—'],
    ['Current streak', `${streak} day${streak === 1 ? '' : 's'}`],
    ['Overall completion rate', `${report.completionRate}%`],
  ];
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.cardTitle, { color: c.text }]}>{report.label}</Text>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.reportRow}>
          <Text style={{ color: c.muted }}>{label}</Text>
          <Text style={{ color: c.text, fontWeight: '700' }}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  cardTitle: { fontSize: 17, fontWeight: '800' },
  bars: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', height: 104 },
  barColumn: { alignItems: 'center', gap: 4, flex: 1 },
  bar: { borderRadius: 4 },
  heatmap: { flexDirection: 'row', gap: 3 },
  heatmapColumn: { gap: 3 },
  cell: { width: 13, height: 13, borderRadius: 3 },
  legendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  reportRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
});
