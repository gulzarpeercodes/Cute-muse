import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { InputManager } from '../input/InputManager';

interface Props {
  getInput: () => InputManager | null;
  onPause: () => void;
  onCamera: () => void;
}

/**
 * On-screen driving controls for touch devices: large ◀ ▶ steering
 * buttons (the mobile steering method) plus GAS / BRAKE / handbrake
 * pedals. Every control tracks its own pointerId(s) with pointer
 * capture, so steering + accelerator + brake all work simultaneously
 * (multitouch), and releasing / cancelling a touch stops that input
 * immediately. All controls feed the same InputManager axes as the
 * keyboard; button steering ramps in and returns to centre smoothly
 * inside InputManager.
 */
export function TouchControls({ getInput, onPause, onCamera }: Props) {
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const pointersRef = useRef(new Map<string, Set<number>>());

  const setControlPressed = (id: string, pointerId: number, down: boolean) => {
    const map = pointersRef.current;
    if (!map.has(id)) map.set(id, new Set());
    const set = map.get(id)!;
    if (down) set.add(pointerId);
    else set.delete(pointerId);
    const isPressed = set.size > 0;
    setPressed((prev) =>
      prev[id] === isPressed ? prev : { ...prev, [id]: isPressed },
    );
    return isPressed;
  };

  /** Handlers for a hold-to-activate button (pedals, handbrake, steer). */
  const holdHandlers = (id: string, apply: (pressed: boolean) => void) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      if (setControlPressed(id, e.pointerId, true)) apply(true);
    },
    onPointerUp: (e: ReactPointerEvent) => {
      e.preventDefault();
      if (!setControlPressed(id, e.pointerId, false)) apply(false);
    },
    onPointerCancel: (e: ReactPointerEvent) => {
      if (!setControlPressed(id, e.pointerId, false)) apply(false);
    },
    onLostPointerCapture: (e: ReactPointerEvent) => {
      if (!setControlPressed(id, e.pointerId, false)) apply(false);
    },
    onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
  });

  // Steering buttons: left/right can both be tracked; net direction wins.
  const steerButtonHandlers = (id: 'steer-left' | 'steer-right') =>
    holdHandlers(id, () => {
      const left = pointersRef.current.get('steer-left')?.size ?? 0;
      const right = pointersRef.current.get('steer-right')?.size ?? 0;
      getInput()?.setButtonSteer((left > 0 ? 1 : 0) - (right > 0 ? 1 : 0));
    });

  // Safety net: if this component unmounts mid-touch (game over, pause),
  // no input may stay stuck on.
  useEffect(() => {
    return () => {
      getInput()?.resetTouch();
    };
  }, [getInput]);

  return (
    <div className="touch-controls" aria-label="Touch driving controls">
      <div className="touch-top-buttons">
        <button
          type="button"
          className="touch-icon-button"
          aria-label="Pause"
          onPointerDown={(e) => e.preventDefault()}
          onClick={onPause}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        </button>
        <button
          type="button"
          className="touch-icon-button"
          aria-label="Change camera"
          onPointerDown={(e) => e.preventDefault()}
          onClick={onCamera}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
            <circle cx="12" cy="13" r="3.4" className="touch-icon-cutout" />
          </svg>
        </button>
      </div>

      <div className="touch-steering">
        <div className="touch-steer-buttons">
          <button
            type="button"
            aria-label="Steer left"
            className={`touch-steer-button${pressed['steer-left'] ? ' touch-pressed' : ''}`}
            {...steerButtonHandlers('steer-left')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15.5 4.5 8 12l7.5 7.5 2.2-2.2L12.4 12l5.3-5.3z" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Steer right"
            className={`touch-steer-button${pressed['steer-right'] ? ' touch-pressed' : ''}`}
            {...steerButtonHandlers('steer-right')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8.5 4.5 16 12l-7.5 7.5-2.2-2.2L11.6 12 6.3 6.7z" />
            </svg>
          </button>
        </div>
      </div>

      <div className="touch-pedals">
        <button
          type="button"
          aria-label="Handbrake"
          className={`touch-handbrake${pressed.handbrake ? ' touch-pressed' : ''}`}
          {...holdHandlers('handbrake', (p) => getInput()?.setTouchHandbrake(p))}
        >
          <span>HB</span>
        </button>
        <button
          type="button"
          aria-label="Brake"
          className={`touch-pedal touch-brake${pressed.brake ? ' touch-pressed' : ''}`}
          {...holdHandlers('brake', (p) => getInput()?.setTouchBrake(p))}
        >
          <span>BRAKE</span>
        </button>
        <button
          type="button"
          aria-label="Accelerator"
          className={`touch-pedal touch-gas${pressed.gas ? ' touch-pressed' : ''}`}
          {...holdHandlers('gas', (p) => getInput()?.setTouchThrottle(p))}
        >
          <span>GAS</span>
        </button>
      </div>

      <div className="touch-rotate-hint">Rotate your phone for a wider view</div>
    </div>
  );
}
