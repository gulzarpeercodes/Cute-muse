import { useState } from 'react';
import { CONFIG } from '../game/config';
import type { ControlSettings } from '../input/controlSettings';
import { SettingsPanel } from './SettingsPanel';
import type { GyroStatus } from './useGyroSteering';

interface Props {
  loading: boolean;
  paused: boolean;
  touchEnabled: boolean;
  settings: ControlSettings;
  onSettingsChange: (settings: ControlSettings) => void;
  gyroStatus: GyroStatus;
  gyroNeedsPermission: boolean;
  onRequestGyroPermission: () => Promise<boolean>;
  onCalibrateGyro: () => Promise<number | null>;
  onStart: () => void;
  onMainMenu: () => void;
  onResetToRoad: () => void;
}

/** Title / pause overlay shown over the live 3D scene. */
export function StartOverlay({
  loading,
  paused,
  touchEnabled,
  settings,
  onSettingsChange,
  gyroStatus,
  gyroNeedsPermission,
  onRequestGyroPermission,
  onCalibrateGyro,
  onStart,
  onMainMenu,
  onResetToRoad,
}: Props) {
  const [showSettings, setShowSettings] = useState(false);

  return (
    <div className="overlay">
      <div className={`overlay-card${showSettings ? ' overlay-card-settings' : ''}`}>
        <p className="overlay-kicker">
          {paused ? 'Paused' : 'Milestone 02 · AI traffic'}
        </p>
        <h1 className="overlay-title">{CONFIG.title}</h1>
        <p className="overlay-subtitle">{CONFIG.subtitle}</p>

        {!showSettings &&
          (touchEnabled ? (
            <ul className="controls-list">
              <li>
                {settings.steering === 'wheel' && 'Drag the wheel to steer'}
                {settings.steering === 'buttons' && 'Hold ◀ ▶ to steer'}
                {settings.steering === 'gyro' && 'Tilt your phone to steer'}
              </li>
              <li>Hold GAS to accelerate · BRAKE to slow / reverse</li>
              <li>HB = handbrake · ❚❚ pauses</li>
            </ul>
          ) : (
            <ul className="controls-list">
              <li><kbd>W</kbd><kbd>↑</kbd> Accelerate</li>
              <li><kbd>S</kbd><kbd>↓</kbd> Brake / reverse</li>
              <li><kbd>A</kbd><kbd>D</kbd> Steer</li>
              <li><kbd>Space</kbd> Handbrake</li>
              <li><kbd>C</kbd> Camera · <kbd>R</kbd> Reset to road</li>
            </ul>
          ))}

        {showSettings && (
          <SettingsPanel
            settings={settings}
            onChange={onSettingsChange}
            gyroStatus={gyroStatus}
            gyroNeedsPermission={gyroNeedsPermission}
            onRequestGyroPermission={onRequestGyroPermission}
            onCalibrateGyro={onCalibrateGyro}
          />
        )}

        <div className="overlay-actions">
          <button
            type="button"
            className="start-button"
            onClick={onStart}
            disabled={loading}
          >
            {loading ? 'Loading world…' : paused ? 'Resume driving' : 'Start driving'}
          </button>
          <button
            type="button"
            className="menu-button overlay-secondary"
            onClick={() => setShowSettings((v) => !v)}
          >
            {showSettings ? 'Close settings' : 'Settings'}
          </button>
          {paused && (
            <>
              <button
                type="button"
                className="menu-button overlay-secondary"
                onClick={onResetToRoad}
              >
                Reset to road
              </button>
              <button
                type="button"
                className="menu-button overlay-secondary"
                onClick={onMainMenu}
              >
                Main menu
              </button>
            </>
          )}
        </div>
        {!loading && !touchEnabled && <p className="overlay-note">or press Enter</p>}
      </div>
    </div>
  );
}
