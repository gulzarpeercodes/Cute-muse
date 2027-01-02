import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../game/config';
import { VehicleState } from '../game/GameState';
import { DriveInput } from '../input/InputManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { RoadSpline } from '../environment/RoadSpline';
import { CarModel } from './CarModel';
import { clamp, dampFactor, lerp } from '../utils/math';

/**
 * Arcade-but-weighty driving on top of a real Rapier rigid body.
 *
 * The controller owns speed/heading/steering (the "game feel" layer) and
 * writes the resulting velocity into the Rapier body each fixed step.
 * Rapier then solves contact with the road deck and guardrails, so crashes
 * and rail-scrapes are physical even though engine/tyre forces are faked.
 * Swapping this velocity control for raycast-wheel physics later only
 * touches this file.
 */
export class VehicleController {
  readonly model = new CarModel();
  private readonly body: RAPIER.RigidBody;
  private readonly physics: PhysicsWorld;
  private nearestIndex = 0;
  private prevLateralOffset =
    -CONFIG.road.width / 2 + CONFIG.road.laneWidth * (CONFIG.road.startLaneIndex + 0.5);
  private smoothedThrottle = 0;
  private smoothedBrake = 0;
  private smoothedYawRate = 0;
  private slopePitch = 0;
  /** When false (game over), driving inputs are ignored and the car coasts to a stop. */
  controlsEnabled = true;
  private roll = 0;
  private pitch = 0;
  private slideOffset = 0;
  private lastSpeed = 0;
  private readonly tmpSample = {
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    left: new THREE.Vector3(),
    yaw: 0,
  };

  constructor(
    physics: PhysicsWorld,
    private readonly spline: RoadSpline,
    private readonly state: VehicleState,
  ) {
    this.physics = physics;
    // Start in the start lane (second from right), facing along the road.
    const startLateral = this.laneCentre(CONFIG.road.startLaneIndex);
    this.spline.sampleAt(0, startLateral, this.tmpSample);
    state.position.copy(this.tmpSample.position);
    state.yaw = this.tmpSample.yaw;
    state.roadDistance = 0;
    state.lateralOffset = startLateral;

    const spawn = this.tmpSample.position.clone();
    spawn.y += 0.56;
    this.body = physics.createCarBody(spawn, state.yaw);
    this.syncMesh(0);
  }

  /** Lateral centre of a lane (index 0 = rightmost/slow). */
  private laneCentre(laneIndex: number): number {
    return -CONFIG.road.width / 2 + CONFIG.road.laneWidth * (laneIndex + 0.5);
  }

  /** Put the car back in the nearest lane at the nearest point on the road. */
  resetToRoad(): void {
    const nearest = this.spline.nearestSample(this.state.position, this.nearestIndex);
    this.nearestIndex = nearest.index;
    const half = CONFIG.road.width / 2;
    const laneIndex = Math.min(
      CONFIG.road.laneCount - 1,
      Math.max(0, Math.floor((this.state.lateralOffset + half) / CONFIG.road.laneWidth)),
    );
    this.placeOnRoad(nearest.distance, this.laneCentre(laneIndex));
  }

  /** Back to the start line for a fresh run (restart / main menu). */
  resetToStart(): void {
    this.nearestIndex = 0;
    this.placeOnRoad(0, this.laneCentre(CONFIG.road.startLaneIndex));
  }

  private placeOnRoad(distance: number, lane: number): void {
    this.spline.sampleAt(distance, lane, this.tmpSample);
    // All five lanes travel the same way: always face along +tangent.
    const yaw = this.tmpSample.yaw;
    this.state.yaw = yaw;
    this.state.speedMs = 0;
    this.state.steering = 0;
    this.state.position.copy(this.tmpSample.position);
    this.state.roadDistance = this.spline.wrapDistance(distance);
    this.state.lateralOffset = lane;
    this.state.grounded = true;
    this.prevLateralOffset = lane;
    this.smoothedThrottle = 0;
    this.smoothedBrake = 0;
    this.smoothedYawRate = 0;

    const pos = this.tmpSample.position.clone();
    pos.y += 0.56;
    this.body.setTranslation(pos, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.body.setRotation(q, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.syncMesh(0);
  }

  /** Called once per fixed physics step, before PhysicsWorld.step(). */
  fixedUpdate(dt: number, rawInput: DriveInput): void {
    const car = CONFIG.car;
    const state = this.state;
    const speed = state.speedMs;
    // After game over the car ignores the driver and brakes to a halt.
    const input: DriveInput = this.controlsEnabled
      ? rawInput
      : { throttle: 0, brake: speed > 0.5 ? 1 : 0, steer: 0, handbrake: Math.abs(speed) > 0.5 };

    // Smooth the pedals so acceleration builds progressively instead of
    // snapping on/off with the key presses.
    const pedalRate = 5.5 * dt;
    this.smoothedThrottle += clamp(input.throttle - this.smoothedThrottle, -pedalRate, pedalRate);
    this.smoothedBrake += clamp(input.brake - this.smoothedBrake, -pedalRate * 1.8, pedalRate * 1.8);
    const speedRatio = clamp(Math.abs(speed) / car.maxSpeedMs, 0, 1);

    // --- Steering: lots of lock when slow, tightens up at highway speed.
    const lock = lerp(car.steerLockLowSpeed, car.steerLockHighSpeed, speedRatio);
    const steerTarget = input.steer * lock;
    const steerRate = (input.steer !== 0 ? 3.2 : 4.8) * lerp(1, 0.55, speedRatio);
    const steerDelta = clamp(steerTarget - state.steering, -steerRate * dt, steerRate * dt);
    state.steering += steerDelta;

    // --- Longitudinal dynamics: engine curve, brakes, drag, handbrake.
    let accel = 0;
    if (this.smoothedThrottle > 0.01) {
      // Strong launch that tapers towards top speed.
      accel += car.engineAccel * this.smoothedThrottle * Math.pow(1 - clamp(speed / car.maxSpeedMs, 0, 1), 0.45);
      if (speed < 0) accel += car.brakeDecel * 0.7; // throttle also stops reversing
    }
    if (this.smoothedBrake > 0.01) {
      if (speed > 0.4) {
        accel -= car.brakeDecel * this.smoothedBrake;
      } else {
        // Held brake at a standstill becomes reverse.
        accel -= car.reverseAccel * this.smoothedBrake * (1 - clamp(-speed / car.maxReverseMs, 0, 1));
      }
    }
    if (input.handbrake && Math.abs(speed) > 0.1) {
      accel -= Math.sign(speed) * car.handbrakeDecel;
    }
    // Aerodynamic drag + rolling resistance.
    accel -= speed * Math.abs(speed) * car.dragCoefficient;
    if (this.smoothedThrottle < 0.05 && this.smoothedBrake < 0.05 && Math.abs(speed) > 0.05) {
      accel -= Math.sign(speed) * car.rollingResistance;
    }
    state.speedMs = clamp(speed + accel * dt, -car.maxReverseMs, car.maxSpeedMs);
    if (this.smoothedThrottle < 0.05 && this.smoothedBrake < 0.05 && Math.abs(state.speedMs) < 0.08) {
      state.speedMs = 0;
    }

    // Guardrail scrape: grinding the rail scrubs speed off.
    if (Math.abs(state.lateralOffset) > CONFIG.road.railContactOffset - 0.25 && Math.abs(state.speedMs) > 1) {
      state.speedMs -= Math.sign(state.speedMs) * 14 * dt;
    }

    // --- Heading from the bicycle model (tan(steer) / wheelbase * speed),
    // smoothed so direction changes never snap.
    // Cap yaw rate by available tyre grip (~13.5 m/s^2 lateral, arcade sports-car grip): without
    // this the bicycle model spins the car like a top at highway speed.
    const gripYawCap = 13.5 / Math.max(Math.abs(state.speedMs), 1);
    const yawRateTarget = clamp(
      (Math.tan(state.steering) / car.wheelBase) *
        state.speedMs *
        (input.handbrake ? 1.45 : 1),
      -gripYawCap,
      gripYawCap,
    );
    this.smoothedYawRate = lerp(
      this.smoothedYawRate,
      yawRateTarget,
      dampFactor(9, dt),
    );
    const yawRate = this.smoothedYawRate;
    state.yaw += yawRate * dt;

    // --- Ground detection + vertical velocity.
    // Root cause of the old "flying car": vertical velocity was overwritten
    // every step with the road-gradient speed, so gravity never acted once
    // the car left the deck (e.g. after climbing a guardrail joint) and it
    // hovered across the grass. Now: raycasts decide whether the road is
    // under the car; grounded, vertical velocity eases to the road slope;
    // airborne, the body's own velocity (gravity included) is preserved.
    const forwardX = Math.sin(state.yaw);
    const forwardZ = Math.cos(state.yaw);
    const ground = this.detectGround(forwardX, forwardZ);
    state.grounded = ground.grounded;
    const currentVy = this.body.linvel().y;
    let verticalSpeed = currentVy;
    if (state.grounded || ground.minDistance < 2.4) {
      const sample = this.spline.samples[this.nearestIndex];
      const horiz = Math.max(Math.hypot(sample.tangent.x, sample.tangent.z), 0.001);
      const alignment =
        (forwardX * sample.tangent.x + forwardZ * sample.tangent.z) / horiz;
      const slopeVy = clamp(
        (state.speedMs * alignment * sample.tangent.y) / horiz,
        -7,
        7,
      );
      // Ease towards the slope velocity: firm contact without a hard pin,
      // and any upward contact impulse from a deck seam is damped out.
      // Near the road this also acts as aerodynamic downforce: a guardrail
      // joint can never launch the car, because upward velocity above the
      // road slope is actively removed while the deck is within reach.
      // Grounded target sits slightly below slope velocity: a constant
      // downforce bias that keeps the tyres planted at highway speed.
      const targetVy = state.grounded
        ? slopeVy - 1.4
        : Math.min(currentVy, slopeVy + 0.2);
      verticalSpeed = currentVy + clamp(targetVy - currentVy, -90 * dt, 36 * dt);
      // Hard cap on upward velocity near the road: contact impulses from
      // guardrail/deck joints can spike vy, but they can't launch the car.
      verticalSpeed = Math.min(verticalSpeed, slopeVy + 1.0);
      this.slopePitch = -Math.asin(clamp(sample.tangent.y, -1, 1)) * alignment;
    }
    this.body.setLinvel(
      {
        x: forwardX * state.speedMs,
        y: verticalSpeed,
        z: forwardZ * state.speedMs,
      },
      true,
    );
    const q = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      state.yaw,
    );
    this.body.setRotation(q, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

    // --- Visual body motion targets (applied in syncMesh).
    const lateralAccel = yawRate * state.speedMs;
    const rollTarget = clamp(lateralAccel * 0.0038, -0.065, 0.065);
    const longitudinalAccel = dt > 0 ? (state.speedMs - this.lastSpeed) / dt : 0;
    const pitchTarget = clamp(-longitudinalAccel * 0.0032, -0.04, 0.05) + this.slopePitch;
    this.roll = lerp(this.roll, rollTarget, dampFactor(7, dt));
    this.pitch = lerp(this.pitch, pitchTarget, dampFactor(6, dt));
    const slideTarget =
      input.handbrake && Math.abs(state.speedMs) > 6
        ? input.steer * clamp(Math.abs(state.speedMs) / 34, 0, 1) * 0.22
        : 0;
    this.slideOffset = lerp(this.slideOffset, slideTarget, dampFactor(5, dt));
    this.lastSpeed = state.speedMs;
  }

  /**
   * Called after the physics step: copy body transform into state + mesh.
   * Returns true if the car has left the playable highway (crossed the
   * boundary derived from the asphalt width, or hit the guardrail hard
   * enough to count as a crash) — Game turns that into GAME OVER.
   */
  postStep(dt: number): boolean {
    const translation = this.body.translation();
    this.state.position.set(translation.x, translation.y - 0.55, translation.z);

    const nearest = this.spline.nearestSample(this.state.position, this.nearestIndex);
    this.nearestIndex = nearest.index;
    const lateralVelocity =
      dt > 0 ? (nearest.lateralOffset - this.prevLateralOffset) / dt : 0;
    this.prevLateralOffset = nearest.lateralOffset;
    this.state.lateralOffset = nearest.lateralOffset;
    this.state.roadDistance = nearest.distance;

    this.syncMesh(dt);

    if (!this.controlsEnabled) return false;
    const road = CONFIG.road;
    const absLateral = Math.abs(nearest.lateralOffset);
    // Escaped past the asphalt edge / guardrail line.
    if (absLateral > road.boundaryOffset) return true;
    // Hard guardrail impact: at the rail and still moving into it fast.
    // A gentle scrape (low lateral speed) just scrubs speed, as before.
    if (
      absLateral > road.railContactOffset &&
      Math.sign(lateralVelocity) === Math.sign(nearest.lateralOffset) &&
      Math.abs(lateralVelocity) > road.crashLateralSpeed &&
      Math.abs(this.state.speedMs) > 4
    ) {
      return true;
    }
    // Fell off the world (shouldn't happen with the boundary above).
    const roadY = this.spline.samples[this.nearestIndex].position.y;
    if (translation.y < roadY - 6) return true;
    return false;
  }

  /** Four downward raycasts near the wheels; grounded if at least two hit. */
  private detectGround(
    forwardX: number,
    forwardZ: number,
  ): { grounded: boolean; minDistance: number } {
    const t = this.body.translation();
    const leftX = forwardZ;
    const leftZ = -forwardX;
    let hits = 0;
    let minDistance = Infinity;
    for (const along of [1.35, -1.35]) {
      for (const side of [0.72, -0.72]) {
        const origin = new THREE.Vector3(
          t.x + forwardX * along + leftX * side,
          t.y + 0.25,
          t.z + forwardZ * along + leftZ * side,
        );
        const dist = this.physics.raycastDown(origin, 3.2, this.body);
        if (dist !== null) minDistance = Math.min(minDistance, dist);
        // Deck top sits ~0.8 m below the ray origin when resting on it.
        if (dist !== null && dist < 1.0) hits++;
      }
    }
    return { grounded: hits >= 2, minDistance };
  }

  private syncMesh(dt: number): void {
    this.model.group.position.copy(this.state.position);
    this.model.group.rotation.y = this.state.yaw + this.slideOffset;
    this.model.update(
      dt,
      this.state.speedMs,
      this.state.steering,
      this.roll,
      this.pitch,
    );
  }
}
