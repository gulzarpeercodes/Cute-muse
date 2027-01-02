/** Player control preferences, persisted in localStorage. */

export type TouchMode = 'auto' | 'on' | 'off';

export interface ControlSettings {
  /** Show touch controls: automatically on touch devices, forced, or never.
   *  Mobile steering is always the on-screen ◀ ▶ buttons. */
  touchMode: TouchMode;
}

export const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  touchMode: 'auto',
};

const STORAGE_KEY = 'highway.controls.v1';

export function loadControlSettings(): ControlSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTROL_SETTINGS };
    // Older saves may carry steering/gyro fields from when tilt and the
    // virtual wheel existed; they are ignored — steering is buttons now.
    const parsed = JSON.parse(raw) as Partial<ControlSettings>;
    return {
      touchMode:
        parsed.touchMode === 'on' || parsed.touchMode === 'off'
          ? parsed.touchMode
          : 'auto',
    };
  } catch {
    return { ...DEFAULT_CONTROL_SETTINGS };
  }
}

export function saveControlSettings(settings: ControlSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode / storage unavailable: settings just won't persist.
  }
}
