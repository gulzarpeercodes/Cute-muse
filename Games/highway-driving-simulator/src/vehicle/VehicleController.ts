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
  private nearestIndex = 0;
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
    // Start in the right-hand lane, facing along the road.
    this.spline.sampleAt(0, -1.5, this.tmpSample);
    state.position.copy(this.tmpSample.position);
    state.yaw = this.tmpSample.yaw;
    state.roadDistance = 0;
    state.lateralOffset = -1.5;

    const spawn = this.tmpSample.position.clone();
    spawn.y += 0.56;
    this.body = physics.createCarBody(spawn, state.yaw);
    this.syncMesh(0);
  }

  /** Put the car back in its lane at the nearest point on the road. */
  resetToRoad(): void {
    const nearest = this.spline.nearestSample(this.state.position, this.nearestIndex);
    this.nearestIndex = nearest.index;
    const lane = this.state.lateralOffset >= 0 ? 1.5 : -1.5;
    this.spline.sampleAt(nearest.distance, lane, this.tmpSample);
    // Face along the road in the direction of the lane's travel.
    const yaw = lane < 0 ? this.tmpSample.yaw : this.tmpSample.yaw + Math.PI;
    this.state.yaw = yaw;
    this.state.speedMs = 0;
    this.state.steering = 0;
    this.state.position.copy(this.tmpSample.position);
    this.state.roadDistance = nearest.distance;
    this.state.lateralOffset = lane;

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
  fixedUpdate(dt: number, input: DriveInput): void {
    const car = CONFIG.car;
    const state = this.state;
    const speed = state.speedMs;
    const speedRatio = clamp(Math.abs(speed) / car.maxSpeedMs, 0, 1);

    // --- Steering: lots of lock when slow, tightens up at highway speed.
    const lock = lerp(car.steerLockLowSpeed, car.steerLockHighSpeed, speedRatio);
    const steerTarget = input.steer * lock;
    const steerRate = input.steer !== 0 ? 3.4 : 4.6;
    const steerDelta = clamp(steerTarget - state.steering, -steerRate * dt, steerRate * dt);
    state.steering += steerDelta;

    // --- Longitudinal dynamics: engine curve, brakes, drag, handbrake.
    let accel = 0;
    if (input.throttle > 0) {
      // Strong launch that tapers towards top speed.
      accel += car.engineAccel * Math.pow(1 - clamp(speed / car.maxSpeedMs, 0, 1), 0.65);
      if (speed < 0) accel += car.brakeDecel * 0.7; // throttle also stops reversing
    }
    if (input.brake > 0) {
      if (speed > 0.4) {
        accel -= car.brakeDecel;
      } else {
        // Held brake at a standstill becomes reverse.
        accel -= car.reverseAccel * (1 - clamp(-speed / car.maxReverseMs, 0, 1));
      }
    }
    if (input.handbrake && Math.abs(speed) > 0.1) {
      accel -= Math.sign(speed) * car.handbrakeDecel;
    }
    // Aerodynamic drag + rolling resistance.
    accel -= speed * Math.abs(speed) * car.dragCoefficient;
    if (input.throttle === 0 && input.brake === 0 && Math.abs(speed) > 0.05) {
      accel -= Math.sign(speed) * car.rollingResistance;
    }
    state.speedMs = clamp(speed + accel * dt, -car.maxReverseMs, car.maxSpeedMs);
    if (input.throttle === 0 && input.brake === 0 && Math.abs(state.speedMs) < 0.08) {
      state.speedMs = 0;
    }

    // Guardrail scrape: grinding the rail scrubs speed off.
    if (Math.abs(state.lateralOffset) > 5.2 && Math.abs(state.speedMs) > 1) {
      state.speedMs -= Math.sign(state.speedMs) * 14 * dt;
    }

    // --- Heading from the bicycle model (tan(steer) / wheelbase * speed).
    const yawRate =
      (Math.tan(state.steering) / car.wheelBase) *
      state.speedMs *
      (input.handbrake ? 1.45 : 1);
    state.yaw += yawRate * dt;

    // --- Write velocity + orientation into the Rapier body.
    const forwardX = Math.sin(state.yaw);
    const forwardZ = Math.cos(state.yaw);
    // Follow the road's gradient so the car hugs crests and dips.
    const sample = this.spline.samples[this.nearestIndex];
    const verticalSpeed = clamp(state.speedMs * sample.tangent.y, -9, 9);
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
    const pitchTarget = clamp(-longitudinalAccel * 0.0032, -0.04, 0.05);
    this.roll = lerp(this.roll, rollTarget, dampFactor(7, dt));
    this.pitch = lerp(this.pitch, pitchTarget, dampFactor(6, dt));
    const slideTarget =
      input.handbrake && Math.abs(state.speedMs) > 6
        ? input.steer * clamp(Math.abs(state.speedMs) / 34, 0, 1) * 0.22
        : 0;
    this.slideOffset = lerp(this.slideOffset, slideTarget, dampFactor(5, dt));
    this.lastSpeed = state.speedMs;
  }

  /** Called after the physics step: copy body transform into state + mesh. */
  postStep(dt: number): void {
    const translation = this.body.translation();
    this.state.position.set(translation.x, translation.y - 0.55, translation.z);

    const nearest = this.spline.nearestSample(this.state.position, this.nearestIndex);
    this.nearestIndex = nearest.index;
    this.state.lateralOffset = nearest.lateralOffset;
    this.state.roadDistance = nearest.distance;

    // Safety net: if the car somehow leaves the world, put it back.
    if (translation.y < -60) this.resetToRoad();

    this.syncMesh(dt);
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
