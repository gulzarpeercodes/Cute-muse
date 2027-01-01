import * as THREE from 'three';

export type GamePhase = 'loading' | 'menu' | 'driving' | 'paused';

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
  };
  elapsedSeconds = 0;
}

/** Small read-only snapshot handed to the React HUD ~15x per second. */
export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  gear: 'D' | 'N' | 'R';
  fps: number;
}
