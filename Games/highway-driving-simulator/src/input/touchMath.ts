/**
 * Pure steering maths for touch / gyro controls.
 * Kept free of DOM access so it can be unit-tested in Node.
 *
 * Sign convention matches DriveInput.steer: +1 = full left, -1 = full right.
 */

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Virtual wheel: rotation (degrees, clockwise positive) -> steer axis. */
export const WHEEL_MAX_ANGLE_DEG = 135;
export function wheelSteerFromAngle(angleDeg: number): number {
  // Turning the wheel clockwise steers right (negative axis).
  return clamp(-angleDeg / WHEEL_MAX_ANGLE_DEG, -1, 1);
}

/** Move `value` toward `target` by at most `maxDelta` (ramp / return). */
export function stepToward(value: number, target: number, maxDelta: number): number {
  if (value < target) return Math.min(target, value + maxDelta);
  if (value > target) return Math.max(target, value - maxDelta);
  return value;
}

/** Shortest signed angular difference a-b, wrapped to (-180, 180]. */
export function angleDeltaDeg(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Convert a deviceorientation reading to a steering-wheel tilt in degrees
 * (clockwise positive = steer right), accounting for screen orientation:
 * portrait reads gamma (left/right tilt), landscape reads beta.
 */
export function tiltDegrees(
  beta: number | null,
  gamma: number | null,
  screenAngleDeg: number,
): number | null {
  if (beta === null || gamma === null) return null;
  const angle = ((Math.round(screenAngleDeg / 90) * 90) % 360 + 360) % 360;
  switch (angle) {
    case 90:
      return beta;
    case 180:
      return -gamma;
    case 270:
      return -beta;
    default:
      return gamma;
  }
}

export const GYRO_FULL_LOCK_DEG = 35;
export const GYRO_DEAD_ZONE_DEG = 2.5;

/**
 * Tilt -> steer axis, with calibration centre, sensitivity multiplier,
 * a small dead zone around centre and optional inversion.
 */
export function gyroSteerFromTilt(
  tiltDeg: number,
  calibrationDeg: number,
  sensitivity: number,
  invert = false,
): number {
  let offset = angleDeltaDeg(tiltDeg, calibrationDeg);
  if (invert) offset = -offset;
  const magnitude = Math.abs(offset);
  if (magnitude <= GYRO_DEAD_ZONE_DEG) return 0;
  const usable = (magnitude - GYRO_DEAD_ZONE_DEG) / (GYRO_FULL_LOCK_DEG - GYRO_DEAD_ZONE_DEG);
  // Tilting clockwise (positive offset) steers right (negative axis).
  return clamp(-Math.sign(offset) * usable * sensitivity, -1, 1);
}
