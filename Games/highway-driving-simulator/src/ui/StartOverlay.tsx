import { CONFIG } from '../game/config';

interface Props {
  loading: boolean;
  paused: boolean;
  onStart: () => void;
}

/** Title / pause overlay shown over the live 3D scene. */
export function StartOverlay({ loading, paused, onStart }: Props) {
  return (
    <div className="overlay">
      <div className="overlay-card">
        <p className="overlay-kicker">Milestone 01 · Highway environment</p>
        <h1 className="overlay-title">{CONFIG.title}</h1>
        <p className="overlay-subtitle">{CONFIG.subtitle}</p>

        <ul className="controls-list">
          <li><kbd>W</kbd><kbd>↑</kbd> Accelerate</li>
          <li><kbd>S</kbd><kbd>↓</kbd> Brake / reverse</li>
          <li><kbd>A</kbd><kbd>D</kbd> Steer</li>
          <li><kbd>Space</kbd> Handbrake</li>
          <li><kbd>C</kbd> Camera · <kbd>R</kbd> Reset to road</li>
        </ul>

        <button
          type="button"
          className="start-button"
          onClick={onStart}
          disabled={loading}
        >
          {loading ? 'Loading world…' : paused ? 'Resume driving' : 'Start driving'}
        </button>
        {!loading && <p className="overlay-note">or press Enter</p>}
      </div>
    </div>
  );
}
