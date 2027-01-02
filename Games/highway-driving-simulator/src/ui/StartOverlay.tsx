import { useState } from 'react';
import { CONFIG } from '../game/config';
import type { BestRecord, Difficulty, PlayerRecords } from '../game/difficulty';
import type { ControlSettings } from '../input/controlSettings';
import { DifficultySelector } from './DifficultySelector';
import { SettingsPanel } from './SettingsPanel';

interface Props {
  loading: boolean;
  paused: boolean;
  touchEnabled: boolean;
  settings: ControlSettings;
  onSettingsChange: (settings: ControlSettings) => void;
  difficulty: Difficulty;
  runDifficulty: Difficulty;
  bests: Record<Difficulty, BestRecord>;
  records: PlayerRecords;
  onDifficultyChange: (difficulty: Difficulty) => void;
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
  difficulty,
  runDifficulty,
  bests,
  records,
  onDifficultyChange,
  onStart,
  onMainMenu,
  onResetToRoad,
}: Props) {
  const [showSettings, setShowSettings] = useState(false);

  return (
    <div className="overlay">
      <div className={`overlay-card${showSettings ? ' overlay-card-settings' : ''}`}>
        <p className="overlay-kicker">
          {paused ? 'Paused' : 'AI traffic · Near-miss combos'}
        </p>
        <h1 className="overlay-title">{CONFIG.title}</h1>
        <p className="overlay-subtitle">{CONFIG.subtitle}</p>

        {!showSettings && (
          <DifficultySelector
            selected={difficulty}
            bests={bests}
            appliesNextRun={paused && difficulty !== runDifficulty}
            disabled={loading}
            onChange={onDifficultyChange}
          />
        )}

        {!showSettings && !paused && records.highestScore > 0 && (
          <p className="menu-records">
            Records: <strong>{records.highestScore.toLocaleString()} pts</strong>
            {' · '}
            {records.longestDistanceM < 1000
              ? `${records.longestDistanceM} m`
              : `${(records.longestDistanceM / 1000).toFixed(2)} km`}
            {records.highestSpeedKmh > 0 && ` · top ${records.highestSpeedKmh} km/h`}
            {records.highestCombo > 0 && ` · combo x${records.highestCombo}`}
          </p>
        )}

        {!showSettings &&
          (touchEnabled ? (
            <ul className="controls-list">
              <li>Hold ◀ ▶ to steer — weave through five lanes of traffic</li>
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
          <SettingsPanel settings={settings} onChange={onSettingsChange} />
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
