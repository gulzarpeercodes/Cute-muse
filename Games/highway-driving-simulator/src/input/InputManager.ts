import {
  clamp,
  stepToward,
  wheelSteerFromAngle,
  WHEEL_MAX_ANGLE_DEG,
} from './touchMath';

/**
 * Unified driving input: keyboard, touch pedals/buttons/wheel and gyro
 * all write into the same normalised axes, so the vehicle controller
 * never cares where input came from.
 *
 * Merge rules (no conflicts, no stuck inputs):
 *  - throttle / brake: whichever source asks for more wins (max).
 *  - handbrake: either source.
 *  - steering: the touch/gyro source wins while it is engaged (including
 *    while it is smoothly returning to centre); otherwise keyboard.
 * Releasing every control, losing window focus, or hiding the tab clears
 * all sources immediately.
 */
export interface DriveInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (right) .. +1 (left) */
  steer: number;
  handbrake: boolean;
}

type SteerSource = 'none' | 'wheel' | 'buttons' | 'gyro';

const BUTTON_RAMP_PER_SEC = 2.4; // 0 -> full lock in ~0.42 s
const BUTTON_RETURN_PER_SEC = 3.6;
const WHEEL_RETURN_DEG_PER_SEC = 540;
// Tilt samples are already filtered in useGyroSteering, so this second
// stage only needs to take the edge off — fast enough to feel direct.
const GYRO_SMOOTH_PER_SEC = 16;

export class InputManager {
  readonly input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  /** Set true for one frame when R is pressed (consumed by Game). */
  resetRequested = false;
  /** Set true for one frame when C is pressed (camera toggle). */
  cameraToggleRequested = false;
  /** Set true for one frame when Enter/Space is pressed on the menu. */
  confirmRequested = false;
  /** Set true for one frame when Esc/P is pressed. */
  pauseToggleRequested = false;

  /** Current virtual-wheel rotation in degrees (clockwise positive).
   *  The touch UI reads this each frame to draw the wheel, including the
   *  smooth return to centre after release. */
  wheelAngleDeg = 0;

  private readonly keys = new Set<string>();
  private disposed = false;

  // Touch / gyro source state.
  private touchThrottle = 0;
  private touchBrake = 0;
  private touchHandbrake = false;
  private steerSource: SteerSource = 'none';
  private wheelHeld = false;
  private buttonSteerDir = 0; // +1 left, -1 right, 0 released
  private buttonSteerValue = 0;
  private gyroSteerTarget = 0;
  private gyroSteerValue = 0;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  // ---------------------------------------------------------- keyboard

  private onKeyDown = (e: KeyboardEvent): void => {
    // Don't steal keys while the player is using a settings control
    // (e.g. arrow keys on the gyro sensitivity slider).
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, select, textarea')) return;
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.keys.add(code);
    if (code === 'KeyR') this.resetRequested = true;
    if (code === 'KeyC') this.cameraToggleRequested = true;
    if (code === 'Enter' || code === 'Space') this.confirmRequested = true;
    if (code === 'Escape' || code === 'KeyP') this.pauseToggleRequested = true;
    this.refreshAxes();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.refreshAxes();
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.resetTouch();
    this.refreshAxes();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) this.onBlur();
  };

  // ----------------------------------------------------- touch / gyro

  setTouchThrottle(pressed: boolean): void {
    this.touchThrottle = pressed ? 1 : 0;
    this.refreshAxes();
  }

  setTouchBrake(pressed: boolean): void {
    this.touchBrake = pressed ? 1 : 0;
    this.refreshAxes();
  }

  setTouchHandbrake(pressed: boolean): void {
    this.touchHandbrake = pressed;
    this.refreshAxes();
  }

  /** Virtual wheel: UI reports the dragged angle and whether it is held. */
  setWheelAngle(angleDeg: number, held: boolean): void {
    this.wheelAngleDeg = clamp(angleDeg, -WHEEL_MAX_ANGLE_DEG, WHEEL_MAX_ANGLE_DEG);
    this.wheelHeld = held;
    if (held) this.steerSource = 'wheel';
    this.refreshAxes();
  }

  /** Left/right buttons: dir +1 = left, -1 = right, 0 = released. */
  setButtonSteer(dir: number): void {
    this.buttonSteerDir = clamp(dir, -1, 1);
    if (dir !== 0) this.steerSource = 'buttons';
    this.refreshAxes();
  }

  /** Gyro: target steer axis (-1..1) from the latest tilt reading. */
  setGyroSteer(steer: number): void {
    this.gyroSteerTarget = clamp(steer, -1, 1);
    this.steerSource = 'gyro';
  }

  /** Clear every touch/gyro input (game over, restart, menu, pause). */
  resetTouch(): void {
    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchHandbrake = false;
    this.steerSource = 'none';
    this.wheelHeld = false;
    this.wheelAngleDeg = 0;
    this.buttonSteerDir = 0;
    this.buttonSteerValue = 0;
    this.gyroSteerTarget = 0;
    this.gyroSteerValue = 0;
    this.refreshAxes();
  }

  /** True while touch/gyro steering owns the steer axis. */
  get touchSteeringActive(): boolean {
    return this.steerSource !== 'none';
  }

  /**
   * Per-frame smoothing: button steering ramps in/out, the released wheel
   * spins back to centre, gyro readings are low-pass filtered. Called by
   * Game every frame with real dt.
   */
  update(dt: number): void {
    if (dt <= 0) return;
    let changed = false;

    if (this.steerSource === 'buttons' || this.buttonSteerValue !== 0) {
      const rate =
        this.buttonSteerDir !== 0 ? BUTTON_RAMP_PER_SEC : BUTTON_RETURN_PER_SEC;
      const next = stepToward(this.buttonSteerValue, this.buttonSteerDir, rate * dt);
      if (next !== this.buttonSteerValue) {
        this.buttonSteerValue = next;
        changed = true;
      }
      if (this.buttonSteerDir === 0 && this.buttonSteerValue === 0 &&
          this.steerSource === 'buttons') {
        this.steerSource = 'none';
        changed = true;
      }
    }

    if (!this.wheelHeld && this.wheelAngleDeg !== 0) {
      this.wheelAngleDeg = stepToward(
        this.wheelAngleDeg,
        0,
        WHEEL_RETURN_DEG_PER_SEC * dt,
      );
      changed = true;
      if (this.wheelAngleDeg === 0 && this.steerSource === 'wheel') {
        this.steerSource = 'none';
      }
    }

    if (this.steerSource === 'gyro') {
      const blend = 1 - Math.exp(-GYRO_SMOOTH_PER_SEC * dt);
      const next = this.gyroSteerValue +
        (this.gyroSteerTarget - this.gyroSteerValue) * blend;
      // Snap to exact neutral once settled in the dead zone, so the car
      // never creeps sideways from a lingering filtered value.
      const settled =
        this.gyroSteerTarget === 0 && Math.abs(next) < 0.002 ? 0 : next;
      if (settled !== this.gyroSteerValue) {
        this.gyroSteerValue = settled;
        changed = true;
      }
    }

    if (changed) this.refreshAxes();
  }

  private touchSteerValue(): number {
    switch (this.steerSource) {
      case 'wheel':
        return wheelSteerFromAngle(this.wheelAngleDeg);
      case 'buttons':
        return this.buttonSteerValue;
      case 'gyro':
        return this.gyroSteerValue;
      default:
        return 0;
    }
  }

  private refreshAxes(): void {
    const k = this.keys;
    const kbThrottle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    const kbBrake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const kbLeft = k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0;
    const kbRight = k.has('KeyD') || k.has('ArrowRight') ? 1 : 0;

    this.input.throttle = Math.max(kbThrottle, this.touchThrottle);
    this.input.brake = Math.max(kbBrake, this.touchBrake);
    this.input.handbrake = k.has('Space') || this.touchHandbrake;
    this.input.steer =
      this.steerSource !== 'none' ? this.touchSteerValue() : kbLeft - kbRight;
  }

  /** Clear one-frame flags after Game has read them. */
  endFrame(): void {
    this.resetRequested = false;
    this.cameraToggleRequested = false;
    this.confirmRequested = false;
    this.pauseToggleRequested = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}
