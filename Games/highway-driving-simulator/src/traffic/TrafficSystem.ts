import * as THREE from 'three';
import { CONFIG, DensitySettings } from '../game/config';
import { VehicleState } from '../game/GameState';
import { RoadSpline } from '../environment/RoadSpline';
import { LaneManager } from './LaneManager';
import { TrafficAI } from './TrafficAI';
import { DensityPreset, TrafficSpawner } from './TrafficSpawner';
import {
  ContactInfo, RoadPose, classifyContact, sweptRoadContact,
} from './TrafficCollision';

/** One classified player-vs-traffic contact event. */
export interface TrafficContactEvent {
  id: number;
  vehicle: TrafficVehicle;
  info: ContactInfo;
}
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
  /** Contact episodes: one event per scrape, re-arm after separation.
   *  Severity may upgrade within an episode (scrape -> heavy). */
  private readonly contactEpisodes = new Map<TrafficVehicle, {
    activationId: number;
    maxSeverity: number;
    separated: boolean;
    lastEventAt: number;
  }>();
  private clock = 0;
  private contactSeq = 0;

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
    this.contactEpisodes.clear();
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
   * Advance traffic one frame. Returns a classified contact event
   * (minor/moderate/heavy) when the player touches traffic this frame
   * — only when `checkCollision` (phase 'driving') — else null.
   * One event per contact episode; severity can upgrade mid-episode.
   */
  update(dt: number, state: VehicleState, checkCollision: boolean): TrafficContactEvent | null {
    if (dt <= 0) return null;
    this.frameCount++;
    this.clock += dt;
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

    let event: TrafficContactEvent | null = null;
    if (checkCollision) {
      // Player lateral velocity from pose travel (for closing speed).
      // Capped to physical lane-change speeds (teleports/reset must
      // not read as a 200 m/s sideways impact).
      const playerLateralVel = this.prevPlayerPose
        ? Math.max(-12, Math.min(12,
            (playerPose.lateral - this.prevPlayerPose.lateral) / dt))
        : 0;
      const playerTravel = this.prevPlayerPose
        ? Math.abs(signedDelta(
            playerPose.distance, this.prevPlayerPose.distance, this.spline.length))
        : 0;
      const severityRank = { minor: 1, moderate: 2, heavy: 3 } as const;

      for (const vehicle of this.vehicles) {
        if (!vehicle.active) continue;
        const relative = Math.abs(signedDelta(
          vehicle.distance, player.roadDistance, this.spline.length));
        if (relative > (vehicle.length + PLAYER_LENGTH) / 2 + 60) {
          // Far away: any episode with this vehicle is long over.
          this.contactEpisodes.delete(vehicle);
          continue;
        }
        const prev = this.prevVehiclePoses.get(vehicle);
        const vehicleTravel = prev
          ? Math.abs(signedDelta(vehicle.distance, prev.distance, this.spline.length))
          : 0;
        const prevPose = prev && prev.activationId === vehicle.activationId &&
          this.prevPlayerPose && playerTravel < 25 && vehicleTravel < 12 &&
          Math.abs(vehicle.lateral - prev.lateral) < 6
          ? prev
          : this.vehiclePose(vehicle);
        const prevPlayer = this.prevPlayerPose && playerTravel < 25
          ? this.prevPlayerPose
          : playerPose;
        const contact = sweptRoadContact(
          prevPlayer, playerPose, prevPose, this.vehiclePose(vehicle),
          this.spline.length,
        );

        let episode = this.contactEpisodes.get(vehicle);
        if (!episode || episode.activationId !== vehicle.activationId) {
          episode = {
            activationId: vehicle.activationId,
            maxSeverity: 0, separated: true, lastEventAt: -Infinity,
          };
          this.contactEpisodes.set(vehicle, episode);
        }
        if (!contact) {
          // Separated: episode can re-arm (with a short cooldown so a
          // bouncing scrape still counts as one event).
          if (!episode.separated &&
              this.clock - episode.lastEventAt > 0.9) {
            episode.separated = true;
            episode.maxSeverity = 0;
          }
          continue;
        }
        // Closing speed along the impact axis (road space).
        const relLateral = playerLateralVel - vehicle.lateralVelocity;
        const relLongitudinal = player.speedMs - vehicle.speed;
        const closing = Math.max(0,
          relLateral * contact.normalX + relLongitudinal * contact.normalZ);
        const info = classifyContact(
          contact.overlap, closing, contact.normalX, contact.normalZ,
        );
        const rank = severityRank[info.severity];
        const isNewEpisode = episode.separated;
        const isUpgrade = rank > episode.maxSeverity;
        if (isNewEpisode || isUpgrade) {
          episode.separated = false;
          episode.maxSeverity = Math.max(episode.maxSeverity, rank);
          episode.lastEventAt = this.clock;
          if (!event ||
              severityRank[info.severity] >
                severityRank[event.info.severity]) {
            event = { id: ++this.contactSeq, vehicle, info };
          }
        } else {
          episode.separated = false;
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
    return event;
  }
}
