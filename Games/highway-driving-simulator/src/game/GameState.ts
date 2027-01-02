import * as THREE from 'three';
import type { BestRecord, Difficulty, PlayerRecords } from './difficulty';
import type { ScoreBreakdown } from './ScoringSystem';

export type GamePhase = 'loading' | 'menu' | 'driving' | 'paused' | 'gameover';

/**
 * Plain-data snapshot of the simulation, kept separate from rendering.
 * This separation is what will let a future multiplayer layer sync the
 * same state over the network without touching the Three.js scene graph.
 */
export interface VehicleState {
  position: THREE.Vector3;
  /** Heading in radians. Forward = (sin(yaw), 0, cos(yaw)). */
  yaw: number;
  /** Signed forward speed in m/s (negative = reversing). */
  speedMs: number;
  /** Current front-wheel steering angle in radians (+ = left). */
  steering: number;
  /** Distance along the road spline in metres (wraps around the loop). */
  roadDistance: number;
  /** Lateral offset from the road centre line (+ = left). */
  lateralOffset: number;
  /** True while the ground-detection rays find the road under the car. */
  grounded: boolean;
}

/** Stats for the current run, shown in the HUD and on the game-over screen.
 *  Owned by ScoringSystem; Game mirrors them here each step. */
export interface RunStats {
  /** Final points, difficulty multiplier included. */
  score: number;
  /** Metres driven this run. */
  distanceM: number;
  /** Highest speed reached this run, km/h. */
  maxSpeedKmh: number;
  /** Average speed (distance / run time), km/h. */
  averageSpeedKmh: number;
  /** Run time while driving, seconds. */
  elapsedSeconds: number;
  /** Near misses scored this run. */
  nearMissCount: number;
  /** Clean overtakes completed this run (near misses included). */
  overtakeCount: number;
  /** Best near-miss combo multiplier reached this run. */
  bestCombo: number;
  /** Points by source (final, multiplied). */
  breakdown: ScoreBreakdown;
}

export class GameState {
  phase: GamePhase = 'loading';
  readonly vehicle: VehicleState = {
    position: new THREE.Vector3(),
    yaw: 0,
    speedMs: 0,
    steering: 0,
    roadDistance: 0,
    lateralOffset: 0,
    grounded: true,
  };
  readonly run: RunStats = {
    score: 0, distanceM: 0, maxSpeedKmh: 0, averageSpeedKmh: 0,
    elapsedSeconds: 0, nearMissCount: 0, overtakeCount: 0, bestCombo: 0,
    breakdown: { distance: 0, speed: 0, overtake: 0, nearMiss: 0, streak: 0 },
  };
  elapsedSeconds = 0;

  resetRun(): void {
    this.run.score = 0;
    this.run.distanceM = 0;
    this.run.maxSpeedKmh = 0;
    this.run.averageSpeedKmh = 0;
    this.run.elapsedSeconds = 0;
    this.run.nearMissCount = 0;
    this.run.overtakeCount = 0;
    this.run.bestCombo = 0;
    this.run.breakdown = {
      distance: 0, speed: 0, overtake: 0, nearMiss: 0, streak: 0,
    };
    this.elapsedSeconds = 0;
  }
}

/** Small read-only snapshot handed to the React HUD ~15x per second. */
export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  gear: 'D' | 'N' | 'R';
  fps: number;
  score: number;
  distanceM: number;
  maxSpeedKmh: number;
  /** Why the run ended (shown on the game-over screen). */
  gameOverReason: 'boundary' | 'traffic';
  /** Latest near-miss event (id 0 = none yet; HUD animates on id change). */
  nearMissId: number;
  nearMissPoints: number;
  nearMissCombo: number;
  nearMissCount: number;
  bestCombo: number;
  /** Difficulty chosen in the menu (persisted; next run uses this). */
  selectedDifficulty: Difficulty;
  /** Difficulty the current / just-finished run is actually using. */
  runDifficulty: Difficulty;
  /** Best score + distance per difficulty. */
  bests: Record<Difficulty, BestRecord>;
  /** True when the just-finished run set a new best for its difficulty. */
  newBest: boolean;
  /** Latest traffic contact event (id 0 = none; HUD animates on change). */
  contactId: number;
  contactSeverity: 'minor' | 'moderate' | 'heavy' | null;
  /** Score multiplier of the current run (1 / 2 / 3). */
  scoreMultiplier: number;
  /** Active combo multiplier (0 = none) + timer fraction for the bar. */
  combo: number;
  comboTimerFraction: number;
  /** Current speed-streak length, seconds (0 = no streak). */
  streakSeconds: number;
  /** Latest streak milestone event (id 0 = none). */
  streakId: number;
  streakPoints: number;
  streakEventSeconds: number;
  overtakeCount: number;
  averageSpeedKmh: number;
  /** Points by source (final, multiplied, floored for display). */
  breakdown: ScoreBreakdown;
  /** Lifetime local records (menu + results). */
  records: PlayerRecords;
  /** True when the just-finished run beat the overall highest score. */
  newOverallBest: boolean;
}
