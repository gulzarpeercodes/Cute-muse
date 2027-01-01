import * as THREE from 'three';
import { RoadSpline } from '../environment/RoadSpline';
import { LaneManager } from './LaneManager';
import { TrafficModel, VehicleSpec, buildTrafficModel } from './VehicleModels';

/** Signed shortest arc-length difference a-b on the closed loop, (-L/2, L/2]. */
export function signedDelta(a: number, b: number, loopLength: number): number {
  let d = (a - b) % loopLength;
  if (d > loopLength / 2) d -= loopLength;
  if (d < -loopLength / 2) d += loopLength;
  return d;
}

/** What the traffic AI needs to know about the player. */
export interface PlayerTrafficInfo {
  roadDistance: number;
  lateralOffset: number;
  speedMs: number;
  length: number;
  width: number;
}

/**
 * One pooled traffic vehicle: simulation state (arc-length position on the
 * spline + lateral offset) plus its visual model. Movement is kinematic —
 * the AI sets speed/lane, this class integrates position along the road
 * centre line and mirrors it into the Three.js group. No Rapier body:
 * traffic follows the road exactly, so analytic motion is both cheaper
 * and more stable than physics for AI cars.
 */
export class TrafficVehicle {
  readonly spec: VehicleSpec;
  readonly model: TrafficModel;
  active = false;

  /** Arc-length position along the spline (m, wraps). */
  distance = 0;
  /** Current lane index (target lane while changing). */
  lane = 0;
  /** Current lateral offset from centre line (interpolates in lane changes). */
  lateral = 0;
  speed = 0;
  targetSpeed = 0;
  /** Current acceleration (m/s^2), for brake-light state. */
  accel = 0;

  // Lane-change state
  changingLane = false;
  private laneChangeFrom = 0;
  private laneChangeTo = 0;
  private laneChangeT = 0;
  private laneChangeDuration = 3.5;
  /** Seconds until this vehicle may consider another lane change. */
  laneChangeCooldown = 0;
  /** Lateral velocity while changing lanes (for heading + collision). */
  lateralVelocity = 0;

  /** World position/yaw from the last sync (collision + tests). */
  readonly worldPosition = new THREE.Vector3();
  worldYaw = 0;

  private wheelAngle = 0;
  private indicatorClock = 0;
  private readonly sample = {
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    left: new THREE.Vector3(),
    yaw: 0,
  };

  constructor(spec: VehicleSpec) {
    this.spec = spec;
    this.model = buildTrafficModel(spec);
  }

  get length(): number { return this.spec.length; }
  get width(): number { return this.spec.width; }

  /** (Re)activate from the pool at a spawn slot. */
  activate(distance: number, lane: number, lanes: LaneManager, colour: number, targetSpeed: number): void {
    this.active = true;
    this.distance = distance;
    this.lane = lane;
    this.lateral = lanes.centreOf(lane);
    this.targetSpeed = targetSpeed;
    this.speed = targetSpeed * 0.92;
    this.accel = 0;
    this.changingLane = false;
    this.lateralVelocity = 0;
    this.laneChangeCooldown = 5 + Math.random() * 8;
    this.model.paintMaterial.color.setHex(colour);
    this.model.group.visible = true;
  }

  deactivate(): void {
    this.active = false;
    this.changingLane = false;
    this.model.group.visible = false;
  }

  /** Begin a gradual lane change (AI has already checked it is safe). */
  startLaneChange(toLane: number, lanes: LaneManager, duration: number): void {
    this.changingLane = true;
    this.lane = toLane;
    this.laneChangeFrom = this.lateral;
    this.laneChangeTo = lanes.centreOf(toLane);
    this.laneChangeT = 0;
    this.laneChangeDuration = duration;
  }

  /** Advance lane-change interpolation; returns true while changing. */
  private updateLaneChange(dt: number): void {
    if (!this.changingLane) {
      this.lateralVelocity = 0;
      return;
    }
    this.laneChangeT += dt / this.laneChangeDuration;
    const t = Math.min(this.laneChangeT, 1);
    // Smoothstep: gentle start, gentle settle — never a sideways jump.
    const eased = t * t * (3 - 2 * t);
    const previous = this.lateral;
    this.lateral = this.laneChangeFrom + (this.laneChangeTo - this.laneChangeFrom) * eased;
    this.lateralVelocity = dt > 0 ? (this.lateral - previous) / dt : 0;
    if (t >= 1) {
      this.changingLane = false;
      this.lateral = this.laneChangeTo;
      this.lateralVelocity = 0;
    }
  }

  /**
   * Integrate one step: AI has set `accel`; speed/position follow, the
   * model is placed on the spline with road slope pitch and a slight
   * heading into lane changes. Wheels spin, brake lights react.
   */
  integrate(dt: number, spline: RoadSpline, lanes: LaneManager): void {
    this.speed = Math.max(0, this.speed + this.accel * dt);
    this.distance = spline.wrapDistance(this.distance + this.speed * dt);
    this.updateLaneChange(dt);
    this.lateral = lanes.clampLateral(this.lateral, this.width);
    if (this.laneChangeCooldown > 0) this.laneChangeCooldown -= dt;

    spline.sampleAt(this.distance, this.lateral, this.sample);
    const { position, tangent } = this.sample;
    this.worldPosition.copy(position);
    const headingOffset = Math.atan2(this.lateralVelocity, Math.max(this.speed, 4));
    this.worldYaw = this.sample.yaw + headingOffset;

    const group = this.model.group;
    group.position.copy(position);
    group.rotation.set(0, this.worldYaw, 0);
    // Pitch with the road slope so vehicles sit on climbs/descents.
    group.rotateX(-Math.asin(THREE.MathUtils.clamp(tangent.y, -1, 1)));

    this.wheelAngle += (this.speed * dt) / this.spec.wheelRadius;
    for (const wheel of this.model.wheels) wheel.rotation.x = this.wheelAngle;

    // Brake lights brighten under deceleration; indicators blink in a
    // lane change. Cheap material tweaks, big believability win.
    const braking = this.accel < -0.6;
    this.model.brakeMaterial.emissiveIntensity = braking ? 3.2 : 0.9;
    if (this.changingLane) {
      this.indicatorClock += dt;
      const on = Math.floor(this.indicatorClock * 2.2) % 2 === 0;
      this.model.indicatorMaterial.emissiveIntensity = on ? 3.0 : 0.15;
    } else {
      this.model.indicatorMaterial.emissiveIntensity = 0.15;
    }
  }
}
