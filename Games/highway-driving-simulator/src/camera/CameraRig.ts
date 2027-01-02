import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { VehicleState } from '../game/GameState';
import { clamp, dampFactor, lerp, lerpAngle } from '../utils/math';

export type CameraMode = 'chase' | 'hood';

/**
 * Camera system with switchable modes: a smooth speed-aware chase
 * camera plus a bonnet-mounted hood camera (press C); a first-person
 * cockpit camera drops in as another mode here later without touching
 * gameplay code.
 */
export class CameraRig {
  mode: CameraMode = 'chase';
  private smoothedYaw = 0;
  private readonly smoothedPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly smoothedLookTarget = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private initialised = false;
  /** Smoothed longitudinal acceleration (m/s^2) for accel/brake feel. */
  private smoothedAccel = 0;
  private lastSpeed = 0;
  /** Impact shake amplitude (m), decays exponentially. */
  private shakeAmplitude = 0;
  private shakeTime = 0;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  /** Collision feedback: shake proportional to impact severity (0..1). */
  addImpactShake(strength: number): void {
    this.shakeAmplitude = Math.min(0.34, Math.max(this.shakeAmplitude, strength * 0.34));
  }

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

    // Longitudinal acceleration estimate (smoothed): drives the subtle
    // camera push/pull under acceleration and braking.
    if (dt > 0) {
      const accel = clamp((vehicle.speedMs - this.lastSpeed) / dt, -24, 18);
      this.smoothedAccel = lerp(this.smoothedAccel, accel, dampFactor(4, dt));
    }
    this.lastSpeed = vehicle.speedMs;
    this.shakeTime += dt;
    this.shakeAmplitude *= Math.exp(-7 * dt);
    if (this.shakeAmplitude < 0.002) this.shakeAmplitude = 0;

    // Narrow screens (portrait phones) get a touch more FOV so the road
    // ahead and neighbouring lanes stay readable with the close camera.
    const aspect = this.camera.aspect || 1.78;
    const portraitBoost = clamp((1.25 - aspect) * 14, 0, 12);
    const targetFov =
      lerp(CONFIG.camera.baseFov, CONFIG.camera.maxFov, speedRatio) + portraitBoost;
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = lerp(this.camera.fov, targetFov, dampFactor(3, dt));
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'hood') {
      // Bonnet mount: ahead of the windshield, just above the hood
      // (see CONFIG.camera.hood*). The previous mount (0.1 m ahead of
      // centre, 1.28 m up) was inside the glass cabin beneath the
      // 1.38 m roof, so the screen filled with roof/windshield.
      // Heading is smoothed firmly — attached to the car, but steering
      // jitter and the visual body roll don't shake the view.
      const hoodYawLambda = lerp(12, 8, speedRatio);
      this.smoothedYaw = this.initialised
        ? lerpAngle(this.smoothedYaw, vehicle.yaw, dampFactor(hoodYawLambda, dt))
        : vehicle.yaw;
      this.initialised = true;
      const forward = this.tmpForward.set(
        Math.sin(this.smoothedYaw),
        0,
        Math.cos(this.smoothedYaw),
      );
      this.camera.position
        .copy(vehicle.position)
        .addScaledVector(forward, CONFIG.camera.hoodForward);
      this.camera.position.y = vehicle.position.y + CONFIG.camera.hoodHeight;
      // Same restrained shake language as chase, scaled down: the
      // camera is bolted to the bonnet, not floating behind the car.
      const microShake = speedRatio > 0.72 ? (speedRatio - 0.72) * 0.02 : 0;
      const shake = this.shakeAmplitude * 0.6 + microShake;
      if (shake > 0) {
        const t = this.shakeTime;
        this.camera.position.x += Math.sin(t * 47.3) * shake;
        this.camera.position.y += Math.sin(t * 59.7 + 1.3) * shake * 0.7;
        this.camera.position.z += Math.cos(t * 41.1 + 0.6) * shake;
      }
      this.lookTarget
        .copy(vehicle.position)
        .addScaledVector(forward, 30);
      this.lookTarget.y = vehicle.position.y + CONFIG.camera.hoodLookHeight;
      this.camera.lookAt(this.lookTarget);
      return;
    }

    // Chase: heading follows with a short, consistent lag. The old
    // speed-lowered yaw lambda (2.1 at speed) let the camera swing wide
    // on steering inputs; a firmer follow keeps the car centred and the
    // road stable while still smoothing direction changes.
    const yawLambda = lerp(5.2, 3.4, speedRatio);
    this.smoothedYaw = this.initialised
      ? lerpAngle(this.smoothedYaw, vehicle.yaw, dampFactor(yawLambda, dt))
      : vehicle.yaw;

    // Close, low framing (5.2 m / 2.0 m) with only a capped whisper of
    // speed pullback — follow distance stays consistent, so the car
    // occupies a steady, comfortable portion of the screen. Portrait
    // aspect pulls back slightly instead of cropping the road.
    const portraitPullback = clamp((1.1 - aspect) * 1.6, 0, 1.1);
    // Acceleration lets the camera breathe back a touch; braking
    // settles it forward. Restrained: +/- ~0.15 m.
    const accelOffset = clamp(this.smoothedAccel * 0.016, -0.14, 0.18);
    const distance =
      CONFIG.camera.chaseDistance +
      speedRatio * CONFIG.camera.speedPullback +
      portraitPullback +
      accelOffset;
    const height =
      CONFIG.camera.chaseHeight +
      speedRatio * CONFIG.camera.speedRise +
      clamp(-this.smoothedAccel * 0.008, -0.05, 0.09);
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
      // Critically-damped-feel exponential smoothing, frame-rate
      // independent: no sudden displacement, no rubber-banding.
      this.smoothedPosition.lerp(desired, dampFactor(7.5, dt));
    }
    this.camera.position.copy(this.smoothedPosition);

    // Restrained shake: a micro vibration at very high speed plus
    // decaying impact shake. Amplitude is centimetres, never enough
    // to obscure the road.
    const microShake = speedRatio > 0.72 ? (speedRatio - 0.72) * 0.045 : 0;
    const shake = this.shakeAmplitude + microShake;
    if (shake > 0) {
      const t = this.shakeTime;
      this.camera.position.x += Math.sin(t * 47.3) * shake;
      this.camera.position.y += Math.sin(t * 59.7 + 1.3) * shake * 0.7;
      this.camera.position.z += Math.cos(t * 41.1 + 0.6) * shake;
    }

    // Look ahead of the car along its heading: traffic stays readable
    // despite the close camera. Target smoothed so steering is calm;
    // slight pitch change under braking/acceleration.
    const forward = new THREE.Vector3(Math.sin(vehicle.yaw), 0, Math.cos(vehicle.yaw));
    this.lookTarget
      .copy(vehicle.position)
      .addScaledVector(forward, 8)
      .add(new THREE.Vector3(
        0,
        1.05 + clamp(this.smoothedAccel * 0.012, -0.1, 0.12),
        0,
      ));
    this.smoothedLookTarget.lerp(this.lookTarget, dampFactor(8, dt));
    this.camera.lookAt(this.smoothedLookTarget);
  }
}
