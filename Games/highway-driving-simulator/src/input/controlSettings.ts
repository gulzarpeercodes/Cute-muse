/** Player control preferences, persisted in localStorage. */

export type SteeringMethod = 'wheel' | 'buttons' | 'gyro';
export type TouchMode = 'auto' | 'on' | 'off';

export interface ControlSettings {
  /** Show touch controls: automatically on touch devices, forced, or never. */
  touchMode: TouchMode;
  steering: SteeringMethod;
  /** Gyro sensitivity multiplier, 0.5 (calm) .. 2 (twitchy). */
  gyroSensitivity: number;
  /** Tilt (degrees) treated as straight-ahead for gyro steering. */
  gyroCalibrationDeg: number;
  /** True once the player has calibrated gyro centre at least once. */
  gyroCalibrated: boolean;
  /** Gyro dead zone in degrees (0..8): tilt within this of centre = neutral. */
  gyroDeadZoneDeg: number;
  /** Flip gyro direction (some devices report tilt with opposite sign). */
  gyroInvert: boolean;
}

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  touchMode: 'auto',
  // Tilt is the primary mobile steering method; players who already
  // saved a different choice keep it (see loadControlSettings).
  steering: 'gyro',
  gyroSensitivity: 1,
  gyroCalibrationDeg: 0,
  gyroCalibrated: false,
  gyroDeadZoneDeg: 3,
  gyroInvert: false,
};

const STORAGE_KEY = 'highway.controls.v1';

export function loadControlSettings(): ControlSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTROL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ControlSettings>;
    return {
      touchMode:
        parsed.touchMode === 'on' || parsed.touchMode === 'off'
          ? parsed.touchMode
          : 'auto',
      steering:
        parsed.steering === 'wheel' ||
        parsed.steering === 'buttons' ||
        parsed.steering === 'gyro'
          ? parsed.steering
          : DEFAULT_CONTROL_SETTINGS.steering,
      gyroSensitivity:
        typeof parsed.gyroSensitivity === 'number'
          ? Math.min(2, Math.max(0.5, parsed.gyroSensitivity))
          : 1,
      gyroCalibrationDeg:
        typeof parsed.gyroCalibrationDeg === 'number'
          ? parsed.gyroCalibrationDeg
          : 0,
      // Saves from before this flag existed: a non-zero centre means the
      // player calibrated at some point.
      gyroCalibrated:
        parsed.gyroCalibrated === true ||
        (typeof parsed.gyroCalibrationDeg === 'number' &&
          parsed.gyroCalibrationDeg !== 0),
      gyroDeadZoneDeg:
        typeof parsed.gyroDeadZoneDeg === 'number'
          ? Math.min(8, Math.max(0, parsed.gyroDeadZoneDeg))
          : DEFAULT_CONTROL_SETTINGS.gyroDeadZoneDeg,
      gyroInvert: parsed.gyroInvert === true,
    };
  } catch {
    return { ...DEFAULT_CONTROL_SETTINGS };
  }
}

export function saveControlSettings(settings: ControlSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode / storage unavailable: settings just won't persist.
  }
}
