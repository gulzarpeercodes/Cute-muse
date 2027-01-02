import type { HudSnapshot } from '../game/GameState';
import { DIFFICULTY_META } from '../game/difficulty';

/** In-game HUD: score panel, speedometer, gear and a small FPS readout. */
export function Hud({ hud }: { hud: HudSnapshot }) {
  const speedRatio = Math.min(hud.speedKmh / 220, 1);
  const fast = hud.speedKmh >= 150;
  return (
    <div className="hud" aria-hidden="true">
      <div className="hud-top-left">
        <span className="hud-logo">HIGHWAY</span>
        <span className="hud-difficulty">
          {DIFFICULTY_META[hud.runDifficulty].label}
        </span>
        <span className="hud-fps">{hud.fps} FPS</span>
      </div>

      <div className="hud-score">
        <span className="hud-score-label">Score</span>
        {/* key remounts every 100 pts so the pop animation replays */}
        <span className="hud-score-value" key={Math.floor(hud.score / 100)}>
          {hud.score.toLocaleString()}
        </span>
        <span className="hud-distance">
          {hud.distanceM < 1000
            ? `${hud.distanceM} m`
            : `${(hud.distanceM / 1000).toFixed(2)} km`}
        </span>
      </div>

      {hud.nearMissId > 0 && (
        <div className="near-miss" key={hud.nearMissId}>
          <span className="near-miss-label">Near miss</span>
          <span className="near-miss-points">+{hud.nearMissPoints}</span>
          {hud.nearMissCombo > 1 && (
            <span className="near-miss-combo">Combo x{hud.nearMissCombo}</span>
          )}
        </div>
      )}

      {hud.contactId > 0 && hud.contactSeverity && (
        <>
          <div
            className={`contact-flash contact-flash-${hud.contactSeverity}`}
            key={`flash-${hud.contactId}`}
          />
          <div className={`contact-plate contact-${hud.contactSeverity}`} key={hud.contactId}>
            {hud.contactSeverity === 'heavy'
              ? 'Heavy impact'
              : hud.contactSeverity === 'moderate'
                ? 'Contact!'
                : 'Scrape'}
          </div>
        </>
      )}

      <div className={`speedometer${fast ? ' speedometer-fast' : ''}`}>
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
