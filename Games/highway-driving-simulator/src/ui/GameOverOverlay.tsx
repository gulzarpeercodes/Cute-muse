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

/** End-of-run results: full stats, score breakdown, records, actions. */
export function GameOverOverlay({ hud, onRestart, onMainMenu }: Props) {
  const difficultyLabel = DIFFICULTY_META[hud.runDifficulty].label;
  const best = hud.bests[hud.runDifficulty];
  const b = hud.breakdown;
  const breakdownRows: Array<[string, number]> = [
    ['Distance', b.distance],
    ['High speed', b.speed],
    ['Overtakes', b.overtake],
    ['Near misses', b.nearMiss],
    ['Speed streaks', b.streak],
  ];
  return (
    <div className="overlay overlay-gameover">
      <div className="overlay-card gameover-card">
        <p className="overlay-kicker gameover-kicker">
          {hud.gameOverReason === 'traffic'
            ? 'Run ended — you hit traffic'
            : 'Run ended — you left the highway'}
          {' · '}
          {difficultyLabel} · {hud.scoreMultiplier}x score
        </p>
        <h1 className="gameover-title">GAME OVER</h1>
        {hud.newOverallBest ? (
          <p className="gameover-newbest">★ New overall record!</p>
        ) : hud.newBest ? (
          <p className="gameover-newbest">★ New best on {difficultyLabel}!</p>
        ) : null}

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
            <dt>Avg speed</dt>
            <dd>
              {hud.averageSpeedKmh} <span className="stat-unit">km/h</span>
            </dd>
          </div>
          <div>
            <dt>Near misses</dt>
            <dd>{hud.nearMissCount}</dd>
          </div>
          <div>
            <dt>Overtakes</dt>
            <dd>{hud.overtakeCount}</dd>
          </div>
          <div>
            <dt>Best combo</dt>
            <dd>{hud.bestCombo > 0 ? `x${hud.bestCombo}` : '—'}</dd>
          </div>
          <div>
            <dt>Difficulty</dt>
            <dd>
              {difficultyLabel} <span className="stat-unit">{hud.scoreMultiplier}x</span>
            </dd>
          </div>
          <div>
            <dt>Best score</dt>
            <dd>{Math.max(best.score, hud.score).toLocaleString()}</dd>
          </div>
        </dl>

        <div className="gameover-breakdown" aria-label="Score breakdown">
          {breakdownRows.map(([label, points]) => (
            <span key={label} className="breakdown-item">
              {label} <strong>{points.toLocaleString()}</strong>
            </span>
          ))}
        </div>

        {best.score > 0 && !hud.newBest && (
          <p className="gameover-best">
            Best on {difficultyLabel}:{' '}
            <strong>{best.score.toLocaleString()} pts</strong> ·{' '}
            {formatDistance(best.distanceM)}
          </p>
        )}
        {hud.records.highestScore > 0 && (
          <p className="gameover-records">
            Records: {hud.records.highestScore.toLocaleString()} pts ·{' '}
            {formatDistance(hud.records.longestDistanceM)}
            {hud.records.highestSpeedKmh > 0 &&
              ` · top ${hud.records.highestSpeedKmh} km/h`}
            {hud.records.highestCombo > 0 &&
              ` · combo x${hud.records.highestCombo}`}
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
