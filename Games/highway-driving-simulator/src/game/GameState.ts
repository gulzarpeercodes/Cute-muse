import * as THREE from 'three';
import type { BestRecord, Difficulty } from './difficulty';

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

/** Stats for the current run, shown in the HUD and on the game-over screen. */
export interface RunStats {
  /** Points: 1 per metre driven + a bonus for sustained high speed. */
  score: number;
  /** Metres driven this run. */
  distanceM: number;
  /** Highest speed reached this run, km/h. */
  maxSpeedKmh: number;
  /** Near misses scored this run. */
  nearMissCount: number;
  /** Best near-miss combo multiplier reached this run. */
  bestCombo: number;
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
    score: 0, distanceM: 0, maxSpeedKmh: 0, nearMissCount: 0, bestCombo: 0,
  };
  elapsedSeconds = 0;

  resetRun(): void {
    this.run.score = 0;
    this.run.distanceM = 0;
    this.run.maxSpeedKmh = 0;
    this.run.nearMissCount = 0;
    this.run.bestCombo = 0;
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
}
