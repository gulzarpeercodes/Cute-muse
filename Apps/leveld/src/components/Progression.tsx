import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ATTRIBUTE_KEYS, ATTRIBUTE_LABELS, attributePercent, type Attributes,
} from '../lib/attributes';
import { ACHIEVEMENTS, type UserStats } from '../lib/achievements';
import { ProgressBar } from './ui';
import { radius, spacing, useColors } from '../theme';

export function AttributesCard({ attributes }: { attributes: Attributes }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Text style={[styles.heading, { color: c.text }]}>Attributes</Text>
      {ATTRIBUTE_KEYS.map((key) => (
        <View key={key} style={{ gap: 4 }}>
          <View style={styles.row}>
            <Text style={{ color: c.text, fontWeight: '600' }}>{ATTRIBUTE_LABELS[key]}</Text>
            <Text style={{ color: c.muted }}>{attributes[key]} pts</Text>
          </View>
          <ProgressBar percent={attributePercent(attributes[key])} />
        </View>
      ))}
      <Text style={{ color: c.muted, fontSize: 13 }}>
        Completing goals trains attributes: Fitness builds Strength, Reading
        builds Knowledge, finishing on time builds Consistency.
      </Text>
    </View>
  );
}

export function AchievementsCard({
  unlockedKeys, stats,
}: {
  unlockedKeys: Set<string>;
  stats: UserStats | null;
}) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Text style={[styles.heading, { color: c.text }]}>
        Achievements · {unlockedKeys.size} / {ACHIEVEMENTS.length}
      </Text>
      {ACHIEVEMENTS.map((a) => {
        const unlocked = unlockedKeys.has(a.key);
        return (
          <View key={a.key} style={[styles.achievement, { opacity: unlocked ? 1 : 0.45 }]}>
            <Text style={{ color: c.text, fontSize: 20, width: 28, textAlign: 'center' }}>
              {unlocked ? a.symbol : '○'}
            </Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.text, fontWeight: '700' }}>{a.title}</Text>
              <Text style={{ color: c.muted, fontSize: 13 }}>{a.description}</Text>
              {!unlocked && stats ? (
                <Text style={{ color: c.muted, fontSize: 12 }}>{a.progress(stats)}</Text>
              ) : null}
            </View>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700' }}>
              {unlocked ? 'UNLOCKED' : 'LOCKED'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  heading: { fontSize: 18, fontWeight: '800' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  achievement: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
});
