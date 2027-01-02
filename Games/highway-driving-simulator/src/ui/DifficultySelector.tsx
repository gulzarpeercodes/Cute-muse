import {
  DIFFICULTIES,
  DIFFICULTY_META,
  difficultyScoreMultiplier,
  difficultyVehicleCount,
  type BestRecord,
  type Difficulty,
} from '../game/difficulty';

interface Props {
  selected: Difficulty;
  bests: Record<Difficulty, BestRecord>;
  /** Shown when changing now won't affect the run in progress (pause). */
  appliesNextRun?: boolean;
  disabled?: boolean;
  onChange: (difficulty: Difficulty) => void;
}

function formatDistance(metres: number): string {
  if (metres < 1000) return `${metres} m`;
  return `${(metres / 1000).toFixed(2)} km`;
}

/**
 * Easy / Medium / Hard picker for the main (and pause) menu.
 * Real buttons in a radiogroup: large tap targets, keyboard focusable,
 * clear selected state. Shows the best score/distance recorded on the
 * selected difficulty — bests are kept separately per difficulty.
 */
export function DifficultySelector({
  selected,
  bests,
  appliesNextRun = false,
  disabled = false,
  onChange,
}: Props) {
  const best = bests[selected];
  const label = DIFFICULTY_META[selected].label;
  return (
    <div className="difficulty">
      <p className="difficulty-label" id="difficulty-label">
        Difficulty
      </p>
      <div
        className="difficulty-options"
        role="radiogroup"
        aria-labelledby="difficulty-label"
      >
        {DIFFICULTIES.map((difficulty) => {
          const meta = DIFFICULTY_META[difficulty];
          const active = difficulty === selected;
          return (
            <button
              key={difficulty}
              type="button"
              role="radio"
              aria-checked={active}
              data-difficulty={difficulty}
              className={`difficulty-option${active ? ' difficulty-option-active' : ''}`}
              disabled={disabled}
              onClick={() => onChange(difficulty)}
            >
              <span className="difficulty-name">{meta.label}</span>
              <span className="difficulty-count">
                {difficultyVehicleCount(difficulty)} cars · {difficultyScoreMultiplier(difficulty)}x score
              </span>
              <span className="difficulty-desc">{meta.description}</span>
            </button>
          );
        })}
      </div>
      <p className="difficulty-best">
        {best.score > 0 ? (
          <>
            Best on {label}:{' '}
            <strong>{best.score.toLocaleString()} pts</strong> ·{' '}
            {formatDistance(best.distanceM)}
          </>
        ) : (
          <>No best on {label} yet — set one!</>
        )}
        {appliesNextRun && (
          <span className="difficulty-note"> · applies to your next run</span>
        )}
      </p>
    </div>
  );
}
