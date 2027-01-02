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

/**
 * Per-driver character, rolled at spawn (type-appropriate): two sedans
 * should never drive identically. Aggression drives following gap,
 * acceleration, jerk, overtaking patience and lane-change eagerness;
 * wander gives the target speed a slow natural drift so platoons break
 * up instead of cruising in lockstep.
 */
export interface DriverProfile {
  /** 0 = cautious … 1 = aggressive. */
  aggression: number;
  /** Multiplier on desired following gap (cautious > 1). */
  gapFactor: number;
  /** Multiplier on comfortable accel/brake. */
  accelFactor: number;
  /** Multiplier on lane-change decision rates. */
  laneChangeEagerness: number;
  /** Seconds stuck behind a slower vehicle before overtaking. */
  overtakePatience: number;
  /** Target-speed wander amplitude (fraction) + rate/phase. */
  wanderAmp: number;
  wanderRate: number;
  wanderPhase: number;
}

/** Roll a driver profile for a vehicle type. */
export function rollDriverProfile(type: string): DriverProfile {
  // Type character: sports drivers push, bus/truck drivers are patient.
  const base: Record<string, number> = {
    sports: 0.72, sedan: 0.45, hatchback: 0.5, suv: 0.42,
    pickup: 0.4, bus: 0.18, truck: 0.15,
  };
  const aggression = Math.min(1, Math.max(0,
    (base[type] ?? 0.45) + (Math.random() * 2 - 1) * 0.28));
  return {
    aggression,
    gapFactor: 1.18 - aggression * 0.38,         // 1.18 cautious .. 0.80 pushy
    accelFactor: 0.75 + aggression * 0.55,       // 0.75 .. 1.30
    laneChangeEagerness: 0.55 + aggression * 1.1,
    overtakePatience: 2.6 - aggression * 2.0,    // 2.6 s .. 0.6 s
    wanderAmp: 0.012 + Math.random() * 0.025,    // ±1.2–3.7 % speed drift
    wanderRate: 0.05 + Math.random() * 0.09,     // slow, ~1–2 min period
    wanderPhase: Math.random() * Math.PI * 2,
  };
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
  /** Base cruising speed (m/s); effective target wanders around this. */
  targetSpeed = 0;
  /** Current acceleration (m/s^2), for brake-light state. */
  accel = 0;
  /** Driver character for this activation (see DriverProfile). */
  profile: DriverProfile = rollDriverProfile('sedan');
  /** Lane this driver prefers to cruise in (returns here after passing). */
  preferredLane = 0;
  /** Seconds since activation (speed wander clock). */
  age = 0;
  /** Increments every activation — lets other systems detect pool reuse. */
  activationId = 0;
  /** Overtaking state machine: cruise / passing / returning right. */
  manoeuvre: 'cruise' | 'overtaking' | 'returning' = 'cruise';
  /** Vehicle being overtaken (with its activationId, pool-safe). */
  overtakeTarget: TrafficVehicle | null = null;
  overtakeTargetActivation = -1;
  overtakeTimer = 0;
  /** How long we've been stuck behind a slower leader (s). */
  stuckTimer = 0;
  /** How long the lane speed cap has held us below target (s). */
  capTimer = 0;
  /** Staggered AI decision clock (performance LOD). */
  decisionTimer = Math.random() * 0.25;

  // Lane-change state
  changingLane = false;
  /** Lane the current change started from (for aborts). */
  laneChangeFromLane = 0;
  private laneChangeFrom = 0;
  private laneChangeTo = 0;
  private laneChangeT = 0;
  private laneChangeDuration = 3.5;
  /** Seconds until this vehicle may consider another lane change. */
  laneChangeCooldown = 0;
  /** Lateral velocity while changing lanes (for heading + collision). */
  lateralVelocity = 0;
  /** Contact nudge velocity (m/s lateral), decays — traffic flinches away. */
  nudgeVelocity = 0;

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

  /** Effective cruising target: base speed with slow natural wander. */
  effectiveTargetSpeed(): number {
    const p = this.profile;
    return this.targetSpeed *
      (1 + p.wanderAmp * Math.sin(this.age * p.wanderRate * Math.PI * 2 + p.wanderPhase));
  }

  /** (Re)activate from the pool at a spawn slot. */
  activate(
    distance: number, lane: number, lanes: LaneManager, colour: number,
    targetSpeed: number, preferredLane = lane,
  ): void {
    this.active = true;
    this.activationId++;
    this.distance = distance;
    this.lane = lane;
    this.preferredLane = preferredLane;
    this.lateral = lanes.centreOf(lane);
    this.targetSpeed = targetSpeed;
    this.speed = targetSpeed * 0.92;
    this.accel = 0;
    this.age = Math.random() * 60; // desync wander phases
    this.profile = rollDriverProfile(this.spec.type);
    this.manoeuvre = 'cruise';
    this.overtakeTarget = null;
    this.overtakeTimer = 0;
    this.stuckTimer = 0;
    this.capTimer = 0;
    this.changingLane = false;
    this.lateralVelocity = 0;
    this.nudgeVelocity = 0;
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
    this.laneChangeFromLane = this.lane;
    this.lane = toLane;
    this.laneChangeFrom = this.lateral;
    this.laneChangeTo = lanes.centreOf(toLane);
    this.laneChangeT = 0;
    this.laneChangeDuration = duration;
  }

  /**
   * Abort a lane change mid-manoeuvre (destination became unsafe, e.g.
   * the player cut in): glide back to the original lane centre from
   * wherever we are, over a duration proportional to progress.
   */
  abortLaneChange(lanes: LaneManager): void {
    if (!this.changingLane) return;
    const progress = Math.min(this.laneChangeT, 1);
    this.laneChangeFrom = this.lateral;
    this.laneChangeTo = lanes.centreOf(this.laneChangeFromLane);
    this.lane = this.laneChangeFromLane;
    this.laneChangeT = 0;
    this.laneChangeDuration = Math.max(0.9, this.laneChangeDuration * progress);
    // Keep the return intention if we still aren't in the preferred lane.
    this.manoeuvre = this.lane !== this.preferredLane ? 'returning' : 'cruise';
    this.overtakeTarget = null;
    this.laneChangeCooldown = 4 + Math.random() * 4;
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
  integrate(
    dt: number, spline: RoadSpline, lanes: LaneManager, syncModel = true,
  ): void {
    this.age += dt;
    this.speed = Math.max(0, this.speed + this.accel * dt);
    this.distance = spline.wrapDistance(this.distance + this.speed * dt);
    this.updateLaneChange(dt);
    if (this.nudgeVelocity !== 0) {
      this.lateral += this.nudgeVelocity * dt;
      this.nudgeVelocity *= Math.exp(-3 * dt);
      if (Math.abs(this.nudgeVelocity) < 0.02) this.nudgeVelocity = 0;
    }
    this.lateral = lanes.clampLateral(this.lateral, this.width);
    if (this.laneChangeCooldown > 0) this.laneChangeCooldown -= dt;

    // Distant vehicles skip the spline sample + model sync most frames
    // (performance LOD); road-space state above stays exact regardless.
    if (!syncModel) return;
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
