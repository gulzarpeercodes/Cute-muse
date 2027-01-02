import type { HudSnapshot } from '../game/GameState';
import { DIFFICULTY_META } from '../game/difficulty';

interface Props {
  hud: HudSnapshot;
  onRestart: () => void;
  onMainMenu: () => void;
}

function formatDistance(metres: number): string {
  if (metres < 1000) return `${metres} m`;
  return `${(metres / 1000).toFixed(2)} km`;
}

/** Shown when the car leaves the highway: final stats + restart/menu. */
export function GameOverOverlay({ hud, onRestart, onMainMenu }: Props) {
  const difficultyLabel = DIFFICULTY_META[hud.runDifficulty].label;
  const best = hud.bests[hud.runDifficulty];
  return (
    <div className="overlay overlay-gameover">
      <div className="overlay-card gameover-card">
        <p className="overlay-kicker gameover-kicker">
          {hud.gameOverReason === 'traffic'
            ? 'Run ended — you hit traffic'
            : 'Run ended — you left the highway'}
          {' · '}
          {difficultyLabel}
        </p>
        <h1 className="gameover-title">GAME OVER</h1>
        {hud.newBest && <p className="gameover-newbest">★ New best on {difficultyLabel}!</p>}

        <dl className="gameover-stats">
          <div>
            <dt>Score</dt>
            <dd>{hud.score.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Distance</dt>
            <dd>{formatDistance(hud.distanceM)}</dd>
          </div>
          <div>
            <dt>Top speed</dt>
            <dd>
              {hud.maxSpeedKmh} <span className="stat-unit">km/h</span>
            </dd>
          </div>
          <div>
            <dt>Near misses</dt>
            <dd>{hud.nearMissCount}</dd>
          </div>
          <div>
            <dt>Best combo</dt>
            <dd>{hud.bestCombo > 0 ? `x${hud.bestCombo}` : '—'}</dd>
          </div>
        </dl>

        {best.score > 0 && (
          <p className="gameover-best">
            Best on {difficultyLabel}:{' '}
            <strong>{best.score.toLocaleString()} pts</strong> ·{' '}
            {formatDistance(best.distanceM)}
          </p>
        )}

        <div className="gameover-actions">
          <button type="button" className="start-button" onClick={onRestart}>
            Restart
          </button>
          <button type="button" className="menu-button" onClick={onMainMenu}>
            Main menu
          </button>
        </div>
      </div>
    </div>
  );
}
