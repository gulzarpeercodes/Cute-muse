/**
 * Keyboard input, normalised into driving axes.
 * Future touch/gamepad support plugs in here by writing to the same axes,
 * so the vehicle controller never cares where input came from.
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

  constructor() {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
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
    this.refreshAxes();
  };

  private refreshAxes(): void {
    const k = this.keys;
    this.input.throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    this.input.brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const left = k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0;
    const right = k.has('KeyD') || k.has('ArrowRight') ? 1 : 0;
    this.input.steer = left - right;
    this.input.handbrake = k.has('Space');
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
  }
}
