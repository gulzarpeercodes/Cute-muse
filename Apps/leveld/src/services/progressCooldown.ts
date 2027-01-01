import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

// Muhammad's rule: a ONE HOUR gap between progress taps on the same
// goal. After tapping +1 / +5 / +10 / a custom amount (or the Home
// circle), that goal's buttons stay off for 60 minutes, so a mis-tap
// can't push a goal from 1 to 2. Other goals are not affected.
//
// Two layers, no database change needed:
//  1. AsyncStorage remembers the last tap time on this device.
//  2. The latest goal_progress row in Supabase is checked too, so a
//     reinstall or another device still respects the hour.

export const PROGRESS_COOLDOWN_MINUTES = 60;
const COOLDOWN_MS = PROGRESS_COOLDOWN_MINUTES * 60 * 1000;

function storageKey(userId: string, goalId: string): string {
  return `leveld:last-tap:${userId}:${goalId}`;
}

export function cooldownRemainingMs(lastTapAt: number | undefined, now = Date.now()): number {
  if (!lastTapAt) return 0;
  return Math.max(0, lastTapAt + COOLDOWN_MS - now);
}

export function cooldownWaitText(remainingMs: number): string {
  const minutes = Math.ceil(remainingMs / 60000);
  return minutes <= 1
    ? 'You can tap again in 1 minute'
    : `You can tap again in ${minutes} minutes`;
}

export function cooldownShortText(remainingMs: number): string {
  return `Wait ${Math.ceil(remainingMs / 60000)} min`;
}

// Last tap time (ms since epoch) per goal, from device + database.
export async function lastTapTimes(userId: string): Promise<Map<string, number>> {
  const times = new Map<string, number>();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const prefix = `leveld:last-tap:${userId}:`;
    const mine = keys.filter((k) => k.startsWith(prefix));
    const pairs = await AsyncStorage.multiGet(mine);
    for (const [key, value] of pairs) {
      const at = value ? Number(value) : NaN;
      if (Number.isFinite(at)) times.set(key.slice(prefix.length), at);
    }
  } catch { /* device memory is a bonus; the database check below still runs */ }
  try {
    const since = new Date(Date.now() - COOLDOWN_MS).toISOString();
    const { data, error } = await supabase
      .from('goal_progress').select('goal_id, created_at')
      .eq('user_id', userId).gte('created_at', since)
      .order('created_at', { ascending: false }).limit(200);
    if (!error) {
      for (const row of data ?? []) {
        const goalId = row.goal_id as string;
        const at = new Date(row.created_at as string).getTime();
        if (at > (times.get(goalId) ?? 0)) times.set(goalId, at);
      }
    }
  } catch { /* offline: device memory above still protects this phone */ }
  return times;
}

export async function cooldownRemainingForGoal(
  userId: string, goalId: string,
): Promise<number> {
  const times = await lastTapTimes(userId);
  return cooldownRemainingMs(times.get(goalId));
}

export async function rememberTap(userId: string, goalId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(storageKey(userId, goalId), String(Date.now()));
  } catch { /* the goal_progress row itself is the lasting record */ }
}
