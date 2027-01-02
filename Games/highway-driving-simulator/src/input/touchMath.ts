/**
 * Pure steering maths for touch controls.
 * Kept free of DOM access so it can be unit-tested in Node.
 *
 * Sign convention matches DriveInput.steer: +1 = full left, -1 = full right.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Move `value` toward `target` by at most `maxDelta` (ramp / return). */
export function stepToward(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return value;
}
