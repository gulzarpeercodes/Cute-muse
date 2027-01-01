import type { HudSnapshot } from '../game/GameState';

/** In-game HUD: speedometer, gear indicator and a small FPS readout. */
export function Hud({ hud }: { hud: HudSnapshot }) {
  const speedRatio = Math.min(hud.speedKmh / 220, 1);
  return (
    <div className="hud" aria-hidden="true">
      <div className="hud-top-left">
        <span className="hud-logo">HIGHWAY</span>
        <span className="hud-fps">{hud.fps} FPS</span>
      </div>

      <div className="hud-score">
        <span className="hud-score-value">{hud.score.toLocaleString()}</span>
        <span className="hud-score-label">score</span>
        <span className="hud-distance">
          {hud.distanceM < 1000
            ? `${hud.distanceM} m`
            : `${(hud.distanceM / 1000).toFixed(2)} km`}
        </span>
      </div>

      <div className="speedometer">
        <div className="speed-bar">
          <div
            className="speed-bar-fill"
            style={{ width: `${speedRatio * 100}%` }}
          />
        </div>
        <div className="speed-readout">
          <span className="speed-value">{hud.speedKmh}</span>
          <span className="speed-unit">km/h</span>
          <span className={`gear gear-${hud.gear.toLowerCase()}`}>{hud.gear}</span>
        </div>
      </div>

      <div className="hud-hint">W A S D drive · Space handbrake · C camera · R reset</div>
    </div>
  );
}
