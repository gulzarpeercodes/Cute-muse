import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputManager } from '../input/InputManager';
import type { ControlSettings } from '../input/controlSettings';
import {
  averageTiltDeg,
  GyroTiltFilter,
  gyroSteerFromTilt,
  tiltDegrees,
} from '../input/touchMath';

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

/** How long calibration averages tilt samples for (hand-tremor proof). */
const CALIBRATION_CAPTURE_MS = 500;

/**
 * Gyroscope steering: listens to deviceorientation while gyro steering is
 * selected, extracts true wheel-roll tilt from the gravity direction
 * (see touchMath), filters jitter/spikes, converts to the shared steer
 * axis with calibration / sensitivity / dead zone, and reports status so
 * the UI can offer permission / calibration / fallback controls.
 */
export function useGyroSteering(
  settings: ControlSettings,
  getInput: () => InputManager | null,
) {
  const [status, setStatus] = useState<GyroStatus>('off');
  const [permissionGranted, setPermissionGranted] = useState(false);
  const lastTiltRef = useRef<number | null>(null);
  const filterRef = useRef(new GyroTiltFilter());
  const captureRef = useRef<number[] | null>(null);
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

  /**
   * Capture straight-ahead: averages tilt samples over ~0.5 s so a hand
   * tremor at the tap moment cannot skew the centre. Resolves to the
   * averaged tilt, or null if no sensor readings arrive.
   */
  const calibrate = useCallback((): Promise<number | null> => {
    if (lastTiltRef.current === null) return Promise.resolve(null);
    return new Promise((resolve) => {
      const samples: number[] = [];
      captureRef.current = samples;
      window.setTimeout(() => {
        if (captureRef.current === samples) captureRef.current = null;
        resolve(
          samples.length > 0
            ? averageTiltDeg(samples)
            : lastTiltRef.current,
        );
      }, CALIBRATION_CAPTURE_MS);
    });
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
    filterRef.current.reset();
    let sawEvent = false;

    const screenAngle = () =>
      window.screen?.orientation?.angle ??
      (window as unknown as { orientation?: number }).orientation ??
      0;
    let lastScreenAngle = screenAngle();

    const onOrientation = (e: DeviceOrientationEvent) => {
      const angle = screenAngle();
      if (angle !== lastScreenAngle) {
        // Rotated mid-game: the tilt axis transforms with the screen, so
        // drop filter history and return to neutral until fresh samples
        // settle — never leave steering stuck from the old orientation.
        // Calibration is in screen-relative tilt degrees and carries over.
        lastScreenAngle = angle;
        filterRef.current.reset();
        lastTiltRef.current = null;
        getInputRef.current()?.setGyroSteer(0);
      }
      const rawTilt = tiltDegrees(e.beta, e.gamma, angle);
      if (rawTilt === null) return; // phone too flat to define roll
      captureRef.current?.push(rawTilt);
      const tilt = filterRef.current.update(
        rawTilt,
        e.timeStamp || performance.now(),
      );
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
        s.gyroDeadZoneDeg,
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
      captureRef.current = null;
      filterRef.current.reset();
    };
  }, [settings.steering, needsPermission, permissionGranted]);

  return { status, needsPermission, requestPermission, calibrate, lastTiltRef };
}
