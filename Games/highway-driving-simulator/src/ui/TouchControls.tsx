import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { InputManager } from '../input/InputManager';
import type { ControlSettings } from '../input/controlSettings';
import type { GyroStatus } from './useGyroSteering';
import { angleDeltaDeg, clamp } from '../input/touchMath';
import { WHEEL_MAX_ANGLE_DEG } from '../input/touchMath';

interface Props {
  settings: ControlSettings;
  gyroStatus: GyroStatus;
  getInput: () => InputManager | null;
  onPause: () => void;
  onCamera: () => void;
}

/**
 * On-screen driving controls for touch devices. Every control tracks its
 * own pointerId(s) with pointer capture, so steering + accelerator +
 * brake all work simultaneously (multitouch), and releasing / cancelling
 * a touch stops that input immediately. All controls feed the same
 * InputManager axes as the keyboard.
 */
export function TouchControls({
  settings,
  gyroStatus,
  getInput,
  onPause,
  onCamera,
}: Props) {
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const pointersRef = useRef(new Map<string, Set<number>>());
  const wheelRef = useRef<HTMLDivElement>(null);
  const tiltMarkerRef = useRef<HTMLDivElement>(null);
  const wheelDragRef = useRef<{ pointerId: number; lastPointerAngle: number } | null>(
    null,
  );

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
  const steerButtonHandlers = (id: 'steer-left' | 'steer-right', dir: number) =>
    holdHandlers(id, () => {
      const left = pointersRef.current.get('steer-left')?.size ?? 0;
      const right = pointersRef.current.get('steer-right')?.size ?? 0;
      getInput()?.setButtonSteer((left > 0 ? 1 : 0) - (right > 0 ? 1 : 0));
      void dir;
    });

  // ------------------------------------------------------ virtual wheel
  const pointerAngleDeg = (e: ReactPointerEvent): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    // 0deg = top of wheel, clockwise positive.
    return (Math.atan2(dx, -dy) * 180) / Math.PI;
  };

  const wheelHandlers = {
    onPointerDown: (e: ReactPointerEvent) => {
      e.preventDefault();
      if (wheelDragRef.current) return; // one finger steers the wheel
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      wheelDragRef.current = {
        pointerId: e.pointerId,
        lastPointerAngle: pointerAngleDeg(e),
      };
      const input = getInput();
      if (input) input.setWheelAngle(input.wheelAngleDeg, true);
      setPressed((p) => ({ ...p, wheel: true }));
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const drag = wheelDragRef.current;
      const input = getInput();
      if (!drag || drag.pointerId !== e.pointerId || !input) return;
      const angle = pointerAngleDeg(e);
      const delta = angleDeltaDeg(angle, drag.lastPointerAngle);
      drag.lastPointerAngle = angle;
      input.setWheelAngle(
        clamp(
          input.wheelAngleDeg + delta,
          -WHEEL_MAX_ANGLE_DEG,
          WHEEL_MAX_ANGLE_DEG,
        ),
        true,
      );
    },
    onPointerUp: (e: ReactPointerEvent) => endWheelDrag(e),
    onPointerCancel: (e: ReactPointerEvent) => endWheelDrag(e),
    onLostPointerCapture: (e: ReactPointerEvent) => endWheelDrag(e),
    onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
  };

  const endWheelDrag = (e: ReactPointerEvent) => {
    const drag = wheelDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    wheelDragRef.current = null;
    const input = getInput();
    // Released: InputManager spins the wheel back to centre smoothly.
    if (input) input.setWheelAngle(input.wheelAngleDeg, false);
    setPressed((p) => ({ ...p, wheel: false }));
  };

  // Draw the wheel rotation every frame (drag + return-to-centre) without
  // re-rendering React.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = wheelRef.current;
      const marker = tiltMarkerRef.current;
      const input = getInput();
      if (el && input) {
        el.style.transform = `rotate(${input.wheelAngleDeg.toFixed(1)}deg)`;
      }
      if (marker && input) {
        // steer +1 = left, so the marker moves left with positive steer.
        marker.style.transform = `translateX(${(-input.input.steer * 54).toFixed(1)}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getInput]);

  // Safety net: if this component unmounts mid-touch (game over, pause),
  // no input may stay stuck on.
  useEffect(() => {
    return () => {
      getInput()?.resetTouch();
    };
  }, [getInput]);

  const gyroFallback = settings.steering === 'gyro' && gyroStatus !== 'active';
  const showWheel = settings.steering === 'wheel';
  const showButtons = settings.steering === 'buttons' || gyroFallback;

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

      {settings.steering === 'gyro' && gyroStatus === 'active' && (
        <div className="touch-gyro-hint">
          {settings.gyroCalibrated
            ? 'Tilt to steer'
            : 'Tilt to steer · calibrate centre in pause Settings'}
        </div>
      )}
      {gyroFallback && (
        <div className="touch-gyro-hint">
          {gyroStatus === 'permission-needed'
            ? 'Enable tilt in Settings (pause menu) — buttons for now'
            : 'Tilt unavailable — buttons for now'}
        </div>
      )}

      <div className="touch-steering">
        {showWheel && (
          <div
            ref={wheelRef}
            className={`touch-wheel${pressed.wheel ? ' touch-pressed' : ''}`}
            role="slider"
            aria-label="Steering wheel"
            {...wheelHandlers}
          >
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="92" className="wheel-rim" />
              <circle cx="100" cy="100" r="76" className="wheel-rim-inner" />
              <path d="M100 100 L26 128 L34 146 L100 116 Z" className="wheel-spoke" />
              <path d="M100 100 L174 128 L166 146 L100 116 Z" className="wheel-spoke" />
              <path d="M92 100 L108 100 L106 178 L94 178 Z" className="wheel-spoke" />
              <rect x="94" y="4" width="12" height="22" rx="4" className="wheel-marker" />
              <circle cx="100" cy="100" r="24" className="wheel-hub" />
              <circle cx="100" cy="100" r="9" className="wheel-hub-centre" />
            </svg>
          </div>
        )}
        {settings.steering === 'gyro' && gyroStatus === 'active' && (
          <div className="touch-tilt-indicator" aria-hidden="true">
            <span className="touch-tilt-label">◀</span>
            <div className="touch-tilt-track">
              <div className="touch-tilt-centre" />
              <div ref={tiltMarkerRef} className="touch-tilt-marker" />
            </div>
            <span className="touch-tilt-label">▶</span>
          </div>
        )}
        {showButtons && (
          <div className="touch-steer-buttons">
            <button
              type="button"
              aria-label="Steer left"
              className={`touch-steer-button${pressed['steer-left'] ? ' touch-pressed' : ''}`}
              {...steerButtonHandlers('steer-left', 1)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15.5 4.5 8 12l7.5 7.5 2.2-2.2L12.4 12l5.3-5.3z" />
              </svg>
            </button>
            <button
              type="button"
              aria-label="Steer right"
              className={`touch-steer-button${pressed['steer-right'] ? ' touch-pressed' : ''}`}
              {...steerButtonHandlers('steer-right', -1)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8.5 4.5 16 12l-7.5 7.5-2.2-2.2L11.6 12 6.3 6.7z" />
              </svg>
            </button>
          </div>
        )}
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
