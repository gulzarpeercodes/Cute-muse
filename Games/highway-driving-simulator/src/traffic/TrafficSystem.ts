import * as THREE from 'three';
import { CONFIG, DensitySettings } from '../game/config';
import { VehicleState } from '../game/GameState';
import { RoadSpline } from '../environment/RoadSpline';
import { LaneManager } from './LaneManager';
import { TrafficAI } from './TrafficAI';
import { DensityPreset, TrafficSpawner } from './TrafficSpawner';
import { RoadPose, checkPlayerCollision, sweptRoadCollision } from './TrafficCollision';
import { PlayerTrafficInfo, TrafficVehicle, signedDelta } from './TrafficVehicle';
import { POOL_COUNTS, TrafficVehicleType, VEHICLE_SPECS } from './VehicleModels';

/** Player car dimensions for traffic AI / collision (matches CarModel). */
export const PLAYER_LENGTH = 4.64;
export const PLAYER_WIDTH = 1.9;

/**
 * AI traffic: owns the pooled vehicles and wires together spawning,
 * AI behaviour, lane management and collision detection. Traffic is
 * kinematic on the road spline (no Rapier bodies), updated once per
 * frame; the player physics/game-over systems are untouched — a
 * traffic collision simply triggers the existing game-over path.
 *
 * Collision is two-layer: a world-space OBB test at the current pose,
 * plus a swept road-space test interpolated from last frame's poses
 * so high closing speeds at low frame rates cannot tunnel through.
 */
export class TrafficSystem {
  readonly group = new THREE.Group();
  readonly vehicles: TrafficVehicle[] = [];
  /** Active density configuration (easy/medium/hard — see config). */
  readonly settings: DensitySettings = { ...CONFIG.traffic.presets[CONFIG.traffic.density] };
  private readonly lanes = new LaneManager();
  private readonly ai: TrafficAI;
  private readonly spawner: TrafficSpawner;
  /** Last frame's road poses for the swept collision check. */
  private prevPlayerPose: RoadPose | null = null;
  private readonly prevVehiclePoses = new Map<TrafficVehicle, RoadPose & { activationId: number }>();
  private frameCount = 0;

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
    this.ai = new TrafficAI(this.lanes, spline.length, this.settings);
    this.spawner = new TrafficSpawner(this.lanes, spline.length, this.settings);
  }

  get activeCount(): number {
    return this.vehicles.reduce((n, v) => n + (v.active ? 1 : 0), 0);
  }

  get loopLength(): number {
    return this.spline.length;
  }

  /**
   * Change density preset ('easy' | 'medium' | 'hard') at runtime —
   * the future difficulty menu calls exactly this. Updates count,
   * spawn gaps, following gaps, lane-change rate and speed spread.
   */
  setDensity(preset: DensityPreset): void {
    Object.assign(this.settings, CONFIG.traffic.presets[preset]);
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
    // Teleports must not sweep: forget last frame's poses.
    this.prevPlayerPose = null;
    this.prevVehiclePoses.clear();
  }

  /** Clear traffic near the player after a reset-to-road (R key). */
  clearNearPlayer(state: VehicleState): void {
    this.spawner.clearNear(this.vehicles, this.playerInfo(state), 45);
    this.prevPlayerPose = null;
  }

  private vehiclePose(vehicle: TrafficVehicle): RoadPose {
    return {
      distance: vehicle.distance,
      lateral: vehicle.lateral,
      heading: Math.atan2(vehicle.lateralVelocity, Math.max(vehicle.speed, 4)),
      length: vehicle.length,
      width: vehicle.width,
    };
  }

  /**
   * Advance traffic one frame. Returns the vehicle the player collided
   * with (only when `checkCollision` — i.e. phase is 'driving'), else null.
   */
  update(dt: number, state: VehicleState, checkCollision: boolean): TrafficVehicle | null {
    if (dt <= 0) return null;
    this.frameCount++;
    const player = this.playerInfo(state);
    this.spawner.update(this.vehicles, player, dt);
    this.ai.update(this.vehicles, player, dt);
    for (let i = 0; i < this.vehicles.length; i++) {
      const vehicle = this.vehicles[i];
      if (!vehicle.active) continue;
      // Model-sync LOD: far-ahead / far-behind vehicles sync their 3D
      // model every 4th frame (staggered); road-space state is exact
      // every frame regardless.
      const relative = signedDelta(vehicle.distance, player.roadDistance, this.spline.length);
      const distant = relative > 650 || relative < -160;
      const sync = !distant || (this.frameCount + i) % 4 === 0;
      vehicle.integrate(dt, this.spline, this.lanes, sync);
    }

    // Current player road pose; heading from lateral drift is derived
    // in the swept check from pose deltas, so store raw heading 0 and
    // let interpolation of lateral position carry the angle... instead
    // compute heading from travel since last frame when available.
    const playerPose: RoadPose = {
      distance: player.roadDistance,
      lateral: player.lateralOffset,
      heading: 0,
      length: PLAYER_LENGTH,
      width: PLAYER_WIDTH,
    };
    if (this.prevPlayerPose) {
      const travel = signedDelta(
        playerPose.distance, this.prevPlayerPose.distance, this.spline.length);
      const lateralTravel = playerPose.lateral - this.prevPlayerPose.lateral;
      if (Math.abs(travel) > 0.01) {
        playerPose.heading = Math.atan2(lateralTravel, Math.abs(travel)) *
          Math.sign(travel || 1);
      }
    }

    let hit: TrafficVehicle | null = null;
    if (checkCollision) {
      hit = checkPlayerCollision(
        player,
        { x: state.position.x, z: state.position.z, yaw: state.yaw },
        this.vehicles,
        this.spline.length,
      );
      // Swept layer: catches tunnelling between frames at high closing
      // speed / low FPS that the end-of-frame test would miss.
      if (!hit && this.prevPlayerPose) {
        const playerTravel = Math.abs(signedDelta(
          playerPose.distance, this.prevPlayerPose.distance, this.spline.length));
        if (playerTravel < 80) { // ignore teleports (reset-to-road)
          for (const vehicle of this.vehicles) {
            if (!vehicle.active) continue;
            const prev = this.prevVehiclePoses.get(vehicle);
            if (!prev || prev.activationId !== vehicle.activationId) continue;
            const relative = Math.abs(signedDelta(
              vehicle.distance, player.roadDistance, this.spline.length));
            if (relative > (vehicle.length + PLAYER_LENGTH) / 2 + 60) continue;
            if (sweptRoadCollision(
              this.prevPlayerPose, playerPose, prev, this.vehiclePose(vehicle),
              this.spline.length,
            )) {
              hit = vehicle;
              break;
            }
          }
        }
      }
    }

    // Remember poses for next frame's swept check.
    this.prevPlayerPose = playerPose;
    for (const vehicle of this.vehicles) {
      if (vehicle.active) {
        this.prevVehiclePoses.set(vehicle, {
          ...this.vehiclePose(vehicle), activationId: vehicle.activationId,
        });
      } else {
        this.prevVehiclePoses.delete(vehicle);
      }
    }
    return hit;
  }
}
