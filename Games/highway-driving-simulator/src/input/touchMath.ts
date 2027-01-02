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
 * Steering-wheel tilt from the gravity direction.
 *
 * Gyro steering is a roll about the screen normal (like turning a real
 * wheel), so the accurate measure is the angle of gravity projected onto
 * the screen plane — not raw beta/gamma. In a landscape hold gamma sits
 * near ±90° (the gimbal region) and beta mixes wheel-roll with how
 * reclined the phone is, which made steering feel inconsistent. The
 * gravity projection is exact for wheel-roll at any recline angle, in
 * every screen orientation.
 *
 * `ax/ay/az` is the "up" direction in device coordinates (the proper-
 * acceleration direction; any consistent scale). Returns clockwise tilt
 * in degrees (positive = right side down = steer right), or null when
 * the phone is too flat for gravity to define a roll angle.
 */
export function gravityTiltDegrees(
  ax: number,
  ay: number,
  az: number,
  screenAngleDeg: number,
): number | null {
  const magnitude = Math.hypot(ax, ay, az);
  if (!Number.isFinite(magnitude) || magnitude === 0) return null;
  const angle = ((Math.round(screenAngleDeg / 90) * 90) % 360 + 360) % 360;
  // Screen-space axes (x right, y up) expressed in device coordinates.
  let sx: number;
  let sy: number;
  switch (angle) {
    case 90: // landscape, device top pointing left
      sx = -ay;
      sy = ax;
      break;
    case 180:
      sx = -ax;
      sy = -ay;
      break;
    case 270: // landscape, device top pointing right
      sx = ay;
      sy = -ax;
      break;
    default: // portrait
      sx = ax;
      sy = ay;
      break;
  }
  // Too flat: gravity is mostly through the screen, roll is undefined.
  if (Math.hypot(sx, sy) < 0.25 * magnitude) return null;
  // Neutral hold: up vector is (0, +1) on screen. Rotating the phone
  // clockwise by t moves it to (-sin t, cos t).
  return (Math.atan2(-sx, sy) * 180) / Math.PI;
}

/**
 * Convert a deviceorientation reading to steering-wheel tilt (clockwise
 * positive = steer right). Beta/gamma first become the up vector in
 * device coordinates — alpha (compass heading) does not affect gravity —
 * then the gravity projection above extracts the true wheel-roll.
 */
export function tiltDegrees(
  beta: number | null,
  gamma: number | null,
  screenAngleDeg: number,
): number | null {
  if (beta === null || gamma === null) return null;
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  const ax = -Math.cos(b) * Math.sin(g);
  const ay = Math.sin(b);
  const az = Math.cos(b) * Math.cos(g);
  return gravityTiltDegrees(ax, ay, az, screenAngleDeg);
}

export const GYRO_FULL_LOCK_DEG = 35;
export const GYRO_DEAD_ZONE_DEG = 3;
export const GYRO_MAX_DEAD_ZONE_DEG = 8;
/** Response-curve exponent: gentler near centre, full lock still at 35°. */
export const GYRO_RESPONSE_EXPONENT = 1.25;

/**
 * Tilt -> steer axis, with calibration centre, sensitivity multiplier,
 * configurable dead zone (smoothly rescaled beyond its edge, so there is
 * no jump when leaving it), a fine-control response curve and optional
 * inversion. Exactly 0 inside the dead zone, so returning the phone to
 * its calibrated position always returns steering to neutral.
 */
export function gyroSteerFromTilt(
  tiltDeg: number,
  calibrationDeg: number,
  sensitivity: number,
  invert = false,
  deadZoneDeg: number = GYRO_DEAD_ZONE_DEG,
): number {
  let offset = angleDeltaDeg(tiltDeg, calibrationDeg);
  if (invert) offset = -offset;
  const deadZone = clamp(deadZoneDeg, 0, GYRO_MAX_DEAD_ZONE_DEG);
  const magnitude = Math.abs(offset);
  if (magnitude <= deadZone) return 0;
  const usable = clamp(
    (magnitude - deadZone) / (GYRO_FULL_LOCK_DEG - deadZone),
    0,
    1,
  );
  const curved = Math.pow(usable, GYRO_RESPONSE_EXPONENT);
  // Tilting clockwise (positive offset) steers right (negative axis).
  return clamp(-Math.sign(offset) * curved * sensitivity, -1, 1);
}

/**
 * Tilt sample filter: frame-rate-independent exponential smoothing plus
 * spike rejection. A single wild reading (sensor glitch) is ignored;
 * a genuine fast movement is accepted once consecutive samples agree.
 * Angle wrap is handled throughout.
 */
export class GyroTiltFilter {
  private value: number | null = null;
  private lastTimeMs = 0;
  private pendingSpike: number | null = null;
  private pendingCount = 0;

  constructor(private readonly timeConstantMs = 45) {}

  reset(): void {
    this.value = null;
    this.pendingSpike = null;
    this.pendingCount = 0;
  }

  get current(): number | null {
    return this.value;
  }

  /** Feed one tilt sample; returns the smoothed tilt in degrees. */
  update(tiltDeg: number, timeMs: number): number {
    if (this.value === null) {
      this.value = tiltDeg;
      this.lastTimeMs = timeMs;
      return this.value;
    }
    const dtMs = Math.max(0, timeMs - this.lastTimeMs);
    this.lastTimeMs = timeMs;
    const delta = angleDeltaDeg(tiltDeg, this.value);

    // Spike rejection: a huge jump in one sample is a glitch unless the
    // following samples confirm the phone really moved that fast.
    if (Math.abs(delta) > 35 && dtMs < 150) {
      if (
        this.pendingSpike !== null &&
        Math.abs(angleDeltaDeg(tiltDeg, this.pendingSpike)) <= 15
      ) {
        this.pendingCount++;
      } else {
        this.pendingSpike = tiltDeg;
        this.pendingCount = 1;
      }
      if (this.pendingCount < 3) return this.value;
      this.pendingSpike = null;
      this.pendingCount = 0;
      this.value = tiltDeg;
      return this.value;
    }
    this.pendingSpike = null;
    this.pendingCount = 0;

    const blend = 1 - Math.exp(-dtMs / this.timeConstantMs);
    this.value += delta * blend;
    // Keep the smoothed angle in (-180, 180].
    this.value = angleDeltaDeg(this.value, 0);
    return this.value;
  }
}

/**
 * Circular mean of tilt samples (degrees) for calibration capture, so a
 * hand tremor or a sample straddling ±180° cannot skew the centre.
 * Returns null for no samples.
 */
export function averageTiltDeg(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  let sin = 0;
  let cos = 0;
  for (const s of samples) {
    const r = (s * Math.PI) / 180;
    sin += Math.sin(r);
    cos += Math.cos(r);
  }
  if (sin === 0 && cos === 0) return null;
  return (Math.atan2(sin, cos) * 180) / Math.PI;
}
