import type { HudSnapshot } from '../game/GameState';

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
  return (
    <div className="overlay overlay-gameover">
      <div className="overlay-card gameover-card">
        <p className="overlay-kicker gameover-kicker">You left the highway</p>
        <h1 className="gameover-title">GAME OVER</h1>

        <dl className="gameover-stats">
          <div>
            <dt>Final score</dt>
            <dd>{hud.score.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Distance travelled</dt>
            <dd>{formatDistance(hud.distanceM)}</dd>
          </div>
          <div>
            <dt>Maximum speed</dt>
            <dd>
              {hud.maxSpeedKmh} <span className="stat-unit">km/h</span>
            </dd>
          </div>
        </dl>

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
