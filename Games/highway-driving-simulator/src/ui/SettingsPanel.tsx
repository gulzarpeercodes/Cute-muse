import { useState } from 'react';
import type {
  ControlSettings,
  SteeringMethod,
  TouchMode,
} from '../input/controlSettings';
import type { GyroStatus } from './useGyroSteering';

interface Props {
  settings: ControlSettings;
  onChange: (settings: ControlSettings) => void;
  gyroStatus: GyroStatus;
  gyroNeedsPermission: boolean;
  onRequestGyroPermission: () => Promise<boolean>;
  /** Returns current tilt to use as centre, or null if no reading yet. */
  onCalibrateGyro: () => number | null;
}

const STEERING_OPTIONS: { value: SteeringMethod; label: string; hint: string }[] = [
  { value: 'wheel', label: 'Steering wheel', hint: 'Drag the wheel' },
  { value: 'buttons', label: 'Buttons', hint: 'Hold ◀ ▶' },
  { value: 'gyro', label: 'Tilt (gyro)', hint: 'Tilt your phone' },
];

const TOUCH_OPTIONS: { value: TouchMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

/** Control settings: steering method, touch visibility, gyro tuning. */
export function SettingsPanel({
  settings,
  onChange,
  gyroStatus,
  gyroNeedsPermission,
  onRequestGyroPermission,
  onCalibrateGyro,
}: Props) {
  const [message, setMessage] = useState<string | null>(null);
  const update = (patch: Partial<ControlSettings>) =>
    onChange({ ...settings, ...patch });

  const selectSteering = async (method: SteeringMethod) => {
    update({ steering: method });
    setMessage(null);
    if (method === 'gyro' && gyroNeedsPermission) {
      const granted = await onRequestGyroPermission();
      if (!granted) {
        // Keep gyro selected so sensitivity/calibration stay reachable;
        // driving falls back to buttons until permission is granted.
        setMessage('Tilt permission denied — buttons will be used while driving. Tap Tilt again to retry.');
      }
    }
  };

  const calibrate = () => {
    const tilt = onCalibrateGyro();
    if (tilt === null) {
      setMessage('No tilt reading yet — hold the phone steady and try again.');
    } else {
      update({ gyroCalibrationDeg: tilt });
      setMessage('Calibrated: this position is now straight-ahead.');
    }
  };

  return (
    <div className="settings-panel">
      <div className="settings-group">
        <p className="settings-label">Steering</p>
        <div className="settings-options" role="radiogroup" aria-label="Steering method">
          {STEERING_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.steering === option.value}
              className={`settings-option${
                settings.steering === option.value ? ' settings-option-active' : ''
              }`}
              onClick={() => void selectSteering(option.value)}
            >
              <span>{option.label}</span>
              <small>{option.hint}</small>
            </button>
          ))}
        </div>
      </div>

      {settings.steering === 'gyro' && (
        <div className="settings-group">
          <p className="settings-label">
            Tilt sensitivity · {settings.gyroSensitivity.toFixed(1)}×
          </p>
          <input
            type="range"
            className="settings-slider"
            min={0.5}
            max={2}
            step={0.1}
            value={settings.gyroSensitivity}
            aria-label="Tilt sensitivity"
            onChange={(e) =>
              update({ gyroSensitivity: Number(e.target.value) })
            }
          />
          <div className="settings-row">
            <button type="button" className="settings-action" onClick={calibrate}>
              Calibrate centre
            </button>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={settings.gyroInvert}
                onChange={(e) => update({ gyroInvert: e.target.checked })}
              />
              Invert tilt
            </label>
          </div>
          <p className="settings-status">
            {gyroStatus === 'active' && 'Tilt sensor active.'}
            {gyroStatus === 'waiting' && 'Waiting for tilt sensor…'}
            {gyroStatus === 'permission-needed' &&
              'Tap Tilt again to allow motion access.'}
            {gyroStatus === 'denied' &&
              'Tilt permission denied — buttons will be used instead.'}
            {gyroStatus === 'unavailable' &&
              'No tilt sensor found — buttons will be used instead.'}
          </p>
        </div>
      )}

      <div className="settings-group">
        <p className="settings-label">Touch controls</p>
        <div className="settings-options" role="radiogroup" aria-label="Touch controls">
          {TOUCH_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.touchMode === option.value}
              className={`settings-option${
                settings.touchMode === option.value ? ' settings-option-active' : ''
              }`}
              onClick={() => update({ touchMode: option.value })}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      {message && <p className="settings-status">{message}</p>}
    </div>
  );
}
