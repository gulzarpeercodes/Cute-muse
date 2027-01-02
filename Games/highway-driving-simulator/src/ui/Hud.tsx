import type { HudSnapshot } from '../game/GameState';
import { DIFFICULTY_META } from '../game/difficulty';

/** In-game HUD: score panel, combo, streak, speedometer, FPS. */
export function Hud({ hud }: { hud: HudSnapshot }) {
  const speedRatio = Math.min(hud.speedKmh / 220, 1);
  const fast = hud.speedKmh >= 150;
  return (
    <div className="hud" aria-hidden="true">
      <div className="hud-top-left">
        <span className="hud-logo">HIGHWAY</span>
        <span className="hud-difficulty">
          {DIFFICULTY_META[hud.runDifficulty].label} · {hud.scoreMultiplier}x
        </span>
        <span className="hud-fps">{hud.fps} FPS</span>
      </div>

      <div className="hud-score">
        <div className="hud-score-main">
          <span className="hud-score-label">Score</span>
          {/* key remounts every 100 pts so the pop animation replays */}
          <span className="hud-score-value" key={Math.floor(hud.score / 100)}>
            {hud.score.toLocaleString()}
          </span>
        </div>
        <div className="hud-score-sub">
          <span>
            {hud.distanceM < 1000
              ? `${hud.distanceM} m`
              : `${(hud.distanceM / 1000).toFixed(2)} km`}
          </span>
          <span>Top {hud.maxSpeedKmh} km/h</span>
          <span>{hud.overtakeCount} overtakes</span>
        </div>
      </div>

      {hud.phase === 'driving' && hud.combo > 0 && (
        <div className="hud-combo">
          <span className="hud-combo-label">Combo</span>
          <span className="hud-combo-value" key={hud.combo}>
            x{hud.combo}
          </span>
          <span className="hud-combo-bar">
            <span
              className="hud-combo-bar-fill"
              style={{ width: `${hud.comboTimerFraction * 100}%` }}
            />
          </span>
        </div>
      )}

      {hud.phase === 'driving' && hud.streakSeconds >= 2 && (
        <div className="hud-streak">
          Speed streak {hud.streakSeconds}s
        </div>
      )}

      {hud.nearMissId > 0 && (
        <div className="near-miss" key={hud.nearMissId}>
          <span className="near-miss-label">Near miss</span>
          <span className="near-miss-points">+{hud.nearMissPoints}</span>
          {hud.nearMissCombo > 1 && (
            <span className="near-miss-combo">Combo x{hud.nearMissCombo}</span>
          )}
        </div>
      )}

      {hud.streakId > 0 && (
        <div className="streak-popup" key={`streak-${hud.streakId}`}>
          <span className="streak-popup-label">
            {hud.streakEventSeconds}s streak
          </span>
          <span className="streak-popup-points">+{hud.streakPoints}</span>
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
          <span className="speed-value">{Math.round(hud.speedKmh)}</span>
          <span className="speed-unit">km/h</span>
          <span className={`gear gear-${hud.gear.toLowerCase()}`}>{hud.gear}</span>
        </div>
      </div>

      <div className="hud-hint">W A S D drive · Space handbrake · C camera · R reset</div>
    </div>
  );
}
