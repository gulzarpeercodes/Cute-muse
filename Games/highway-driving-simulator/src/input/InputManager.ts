import { clamp, stepToward } from './touchMath';

/**
 * Unified driving input: keyboard and touch pedals/steering buttons
 * write into the same normalised axes, so the vehicle controller
 * never cares where input came from.
 *
 * Merge rules (no conflicts, no stuck inputs):
 *  - throttle / brake: whichever source asks for more wins (max).
 *  - handbrake: either source.
 *  - steering: the touch buttons win while engaged (including while
 *    smoothly returning to centre); otherwise keyboard.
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

type SteerSource = 'none' | 'buttons';

const BUTTON_RAMP_PER_SEC = 3.4; // controller adds progressive smoothing
const BUTTON_RETURN_PER_SEC = 4.6;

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

  private readonly keys = new Set<string>();
  private disposed = false;

  // Touch source state.
  private touchThrottle = 0;
  private touchBrake = 0;
  private touchHandbrake = false;
  private steerSource: SteerSource = 'none';
  private buttonSteerDir = 0; // +1 left, -1 right, 0 released
  private buttonSteerValue = 0;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  // ---------------------------------------------------------- keyboard

  private onKeyDown = (e: KeyboardEvent): void => {
    // Don't steal keys while the player is using a settings control
    // (e.g. arrow keys in a settings control).
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, select, textarea')) return;
    const code = e.code;
    // A focused menu button owns Enter/Space (keyboard-accessible
    // difficulty/settings buttons): let the click happen instead of
    // also treating the key as "start driving".
    const onButton = !!(target && target.closest('button'));
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      (code === 'Space' && !onButton)
    ) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.keys.add(code);
    if (code === 'KeyR') this.resetRequested = true;
    if (code === 'KeyC') this.cameraToggleRequested = true;
    if ((code === 'Enter' || code === 'Space') && !onButton) {
      this.confirmRequested = true;
    }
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

  // ---------------------------------------------------------- touch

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

  /** Left/right buttons: dir +1 = left, -1 = right, 0 = released. */
  setButtonSteer(dir: number): void {
    this.buttonSteerDir = clamp(dir, -1, 1);
    if (dir !== 0) this.steerSource = 'buttons';
    this.refreshAxes();
  }

  /** Clear every touch input (game over, restart, menu, pause). */
  resetTouch(): void {
    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchHandbrake = false;
    this.steerSource = 'none';
    this.buttonSteerDir = 0;
    this.buttonSteerValue = 0;
    this.refreshAxes();
  }

  /** True while touch steering owns the steer axis. */
  get touchSteeringActive(): boolean {
    return this.steerSource !== 'none';
  }

  /**
   * Per-frame smoothing: button steering ramps in while held and
   * smoothly returns to centre on release. Called by Game every frame
   * with real dt.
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



    if (changed) this.refreshAxes();
  }

  private touchSteerValue(): number {
    return this.steerSource === 'buttons' ? this.buttonSteerValue : 0;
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
