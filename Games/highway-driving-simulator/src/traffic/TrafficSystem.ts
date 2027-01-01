import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { VehicleState } from '../game/GameState';
import { RoadSpline } from '../environment/RoadSpline';
import { LaneManager } from './LaneManager';
import { TrafficAI } from './TrafficAI';
import { DensityPreset, TrafficSpawner } from './TrafficSpawner';
import { checkPlayerCollision } from './TrafficCollision';
import { PlayerTrafficInfo, TrafficVehicle } from './TrafficVehicle';
import { POOL_COUNTS, TrafficVehicleType, VEHICLE_SPECS } from './VehicleModels';

/** Player car dimensions for traffic AI / collision (matches CarModel). */
export const PLAYER_LENGTH = 4.64;
export const PLAYER_WIDTH = 1.9;

/**
 * Milestone 02 AI traffic: owns the pooled vehicles and wires together
 * spawning, AI behaviour, lane management and collision detection.
 * Traffic is kinematic on the road spline (no Rapier bodies), updated
 * once per frame; the player physics/game-over systems are untouched —
 * a traffic collision simply triggers the existing game-over path.
 */
export class TrafficSystem {
  readonly group = new THREE.Group();
  readonly vehicles: TrafficVehicle[] = [];
  private readonly lanes = new LaneManager();
  private readonly ai: TrafficAI;
  private readonly spawner: TrafficSpawner;

  constructor(private readonly spline: RoadSpline) {
    // Pre-build the whole pool up front: spawning then allocates nothing
    // and can never cause a frame hitch.
    const types = Object.keys(POOL_COUNTS) as TrafficVehicleType[];
    for (const type of types) {
      for (let i = 0; i < POOL_COUNTS[type]; i++) {
        if (this.vehicles.length >= CONFIG.traffic.maxVehicles) break;
        const vehicle = new TrafficVehicle(VEHICLE_SPECS[type]);
        this.vehicles.push(vehicle);
        this.group.add(vehicle.model.group);
      }
    }
    this.ai = new TrafficAI(this.lanes, spline.length);
    this.spawner = new TrafficSpawner(this.lanes, spline.length);
  }

  get activeCount(): number {
    return this.vehicles.reduce((n, v) => n + (v.active ? 1 : 0), 0);
  }

  /** Change density preset ('easy' | 'medium' | 'hard') at runtime. */
  setDensity(preset: DensityPreset): void {
    this.spawner.setDensity(preset);
  }

  private playerInfo(state: VehicleState): PlayerTrafficInfo {
    return {
      roadDistance: state.roadDistance,
      lateralOffset: state.lateralOffset,
      speedMs: state.speedMs,
      length: PLAYER_LENGTH,
      width: PLAYER_WIDTH,
    };
  }

  /** Fresh traffic distribution ahead of the player (start/restart/menu). */
  reset(state: VehicleState): void {
    this.spawner.populateInitial(this.vehicles, this.playerInfo(state));
    // Place models immediately so the first rendered frame is correct.
    for (const vehicle of this.vehicles) {
      if (vehicle.active) vehicle.integrate(0, this.spline, this.lanes);
    }
  }

  /** Clear traffic near the player after a reset-to-road (R key). */
  clearNearPlayer(state: VehicleState): void {
    this.spawner.clearNear(this.vehicles, this.playerInfo(state), 45);
  }

  /**
   * Advance traffic one frame. Returns the vehicle the player collided
   * with (only when `checkCollision` — i.e. phase is 'driving'), else null.
   */
  update(dt: number, state: VehicleState, checkCollision: boolean): TrafficVehicle | null {
    if (dt <= 0) return null;
    const player = this.playerInfo(state);
    this.spawner.update(this.vehicles, player, dt);
    this.ai.update(this.vehicles, player, dt);
    for (const vehicle of this.vehicles) {
      if (vehicle.active) vehicle.integrate(dt, this.spline, this.lanes);
    }
    if (!checkCollision) return null;
    return checkPlayerCollision(
      player,
      { x: state.position.x, z: state.position.z, yaw: state.yaw },
      this.vehicles,
      this.spline.length,
    );
  }
}
