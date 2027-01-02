import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputManager } from '../input/InputManager';
import type { ControlSettings } from '../input/controlSettings';
import { gyroSteerFromTilt, tiltDegrees } from '../input/touchMath';

export type GyroStatus =
  | 'off' // gyro steering not selected
  | 'permission-needed' // iOS: must ask from a user tap first
  | 'waiting' // listening, no sensor reading yet
  | 'active' // receiving tilt readings
  | 'denied' // permission refused
  | 'unavailable'; // no orientation sensor / API

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * Gyroscope steering: listens to deviceorientation while gyro steering is
 * selected, converts tilt to the shared steer axis (with calibration,
 * sensitivity, dead zone, smoothing in InputManager), and reports status
 * so the UI can offer permission / calibration / fallback controls.
 */
export function useGyroSteering(
  settings: ControlSettings,
  getInput: () => InputManager | null,
) {
  const [status, setStatus] = useState<GyroStatus>('off');
  const [permissionGranted, setPermissionGranted] = useState(false);
  const lastTiltRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const getInputRef = useRef(getInput);
  getInputRef.current = getInput;

  const needsPermission =
    typeof window !== 'undefined' &&
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof (DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission)
      .requestPermission === 'function';

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (!needsPermission) {
      setPermissionGranted(true);
      return true;
    }
    try {
      const result = await (
        DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission
      ).requestPermission!();
      const granted = result === 'granted';
      setPermissionGranted(granted);
      if (!granted) setStatus('denied');
      return granted;
    } catch {
      setStatus('denied');
      return false;
    }
  }, [needsPermission]);

  /** Set the phone's current tilt as straight-ahead. Returns success. */
  const calibrate = useCallback((): number | null => {
    return lastTiltRef.current;
  }, []);

  useEffect(() => {
    if (settings.steering !== 'gyro') {
      setStatus('off');
      return;
    }
    if (typeof DeviceOrientationEvent === 'undefined') {
      setStatus('unavailable');
      return;
    }
    if (needsPermission && !permissionGranted) {
      setStatus('permission-needed');
      return;
    }
    setStatus('waiting');
    let sawEvent = false;
    const onOrientation = (e: DeviceOrientationEvent) => {
      const screenAngle =
        window.screen?.orientation?.angle ??
        (window as unknown as { orientation?: number }).orientation ??
        0;
      const tilt = tiltDegrees(e.beta, e.gamma, screenAngle);
      if (tilt === null) return;
      lastTiltRef.current = tilt;
      if (!sawEvent) {
        sawEvent = true;
        setStatus('active');
      }
      const s = settingsRef.current;
      const steer = gyroSteerFromTilt(
        tilt,
        s.gyroCalibrationDeg,
        s.gyroSensitivity,
        s.gyroInvert,
      );
      getInputRef.current()?.setGyroSteer(steer);
    };
    window.addEventListener('deviceorientation', onOrientation);
    // No readings at all -> sensor unavailable; UI falls back to buttons.
    const timer = window.setTimeout(() => {
      if (!sawEvent) setStatus('unavailable');
    }, 3000);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      window.clearTimeout(timer);
      lastTiltRef.current = null;
    };
  }, [settings.steering, needsPermission, permissionGranted]);

  return { status, needsPermission, requestPermission, calibrate, lastTiltRef };
}
