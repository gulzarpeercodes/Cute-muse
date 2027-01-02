import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { VehicleState } from '../game/GameState';
import { clamp, dampFactor, lerp, lerpAngle } from '../utils/math';

export type CameraMode = 'chase' | 'hood';

/**
 * Camera system with switchable modes. Milestone 01 ships a smooth
 * speed-aware chase camera plus a simple hood camera (press C) to prove
 * the mode system; a first-person cockpit camera drops in as another mode
 * here later without touching gameplay code.
 */
export class CameraRig {
  mode: CameraMode = 'chase';
  private smoothedYaw = 0;
  private readonly smoothedPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly smoothedLookTarget = new THREE.Vector3();
  private initialised = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  toggleMode(): void {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
    this.initialised = false;
  }

  /** Jump straight behind the car (start of game / after reset). */
  snapTo(vehicle: VehicleState): void {
    this.smoothedYaw = vehicle.yaw;
    this.initialised = false;
    this.update(0.016, vehicle);
  }

  update(dt: number, vehicle: VehicleState): void {
    const speedRatio = clamp(Math.abs(vehicle.speedMs) / CONFIG.car.maxSpeedMs, 0, 1);

    // Speed-aware FOV: subtle widening sells velocity at highway pace.
    const targetFov = lerp(CONFIG.camera.baseFov, CONFIG.camera.maxFov, speedRatio);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = lerp(this.camera.fov, targetFov, dampFactor(3, dt));
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'hood') {
      const forward = new THREE.Vector3(Math.sin(vehicle.yaw), 0, Math.cos(vehicle.yaw));
      this.camera.position
        .copy(vehicle.position)
        .addScaledVector(forward, 0.1)
        .add(new THREE.Vector3(0, 1.28, 0));
      this.lookTarget
        .copy(vehicle.position)
        .addScaledVector(forward, 30)
        .add(new THREE.Vector3(0, 1.1, 0));
      this.camera.lookAt(this.lookTarget);
      return;
    }

    // Chase: yaw follows the car with gentle lag (less at speed, so curves
    // sweep smoothly), distance/height grow slightly with speed. All
    // smoothing is exponential (frame-rate independent).
    const yawLambda = lerp(4.2, 2.1, speedRatio);
    this.smoothedYaw = this.initialised
      ? lerpAngle(this.smoothedYaw, vehicle.yaw, dampFactor(yawLambda, dt))
      : vehicle.yaw;

    // Close chase framing (6.2 m / 2.4 m at rest, easing out slightly
    // with speed): the car fills more of the frame while the look-ahead
    // below keeps traffic ahead readable.
    const distance = CONFIG.camera.chaseDistance + speedRatio * 1.6;
    const height = CONFIG.camera.chaseHeight + speedRatio * 0.5;
    const desired = new THREE.Vector3(
      vehicle.position.x - Math.sin(this.smoothedYaw) * distance,
      vehicle.position.y + height,
      vehicle.position.z - Math.cos(this.smoothedYaw) * distance,
    );

    if (!this.initialised) {
      this.smoothedPosition.copy(desired);
      this.smoothedLookTarget.copy(vehicle.position);
      this.initialised = true;
    } else {
      this.smoothedPosition.lerp(desired, dampFactor(6.5, dt));
    }
    this.camera.position.copy(this.smoothedPosition);

    // Look slightly ahead of the car along its heading, with the target
    // itself smoothed so steering inputs don't jerk the view.
    const forward = new THREE.Vector3(Math.sin(vehicle.yaw), 0, Math.cos(vehicle.yaw));
    this.lookTarget
      .copy(vehicle.position)
      .addScaledVector(forward, 7)
      .add(new THREE.Vector3(0, 1.2, 0));
    this.smoothedLookTarget.lerp(this.lookTarget, dampFactor(8, dt));
    this.camera.lookAt(this.smoothedLookTarget);
  }
}
