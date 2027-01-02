import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import type { HudSnapshot } from './game/GameState';
import { Hud } from './ui/Hud';
import { StartOverlay } from './ui/StartOverlay';
import { GameOverOverlay } from './ui/GameOverOverlay';
import { TouchControls } from './ui/TouchControls';
import { useGyroSteering } from './ui/useGyroSteering';
import {
  loadControlSettings,
  saveControlSettings,
  type ControlSettings,
} from './input/controlSettings';
import { isCoarsePointer } from './utils/device';

/**
 * React shell: owns the canvas container, HUD state and control settings.
 * All 3D/game logic lives in src/game + systems; React only renders menus
 * and the touch controls, which write into the same InputManager axes as
 * the keyboard.
 */
export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'loading',
    speedKmh: 0,
    gear: 'N',
    fps: 0,
    score: 0,
    distanceM: 0,
    maxSpeedKmh: 0,
    gameOverReason: 'boundary',
  });
  const [settings, setSettings] = useState<ControlSettings>(loadControlSettings);
  const [coarsePointer, setCoarsePointer] = useState(isCoarsePointer);

  useEffect(() => {
    saveControlSettings(settings);
  }, [settings]);

  // Re-evaluate touch detection if the pointer type changes (e.g. a tablet
  // gets a mouse, or the window moves to a touch display).
  useEffect(() => {
    const queries = [
      window.matchMedia('(pointer: coarse)'),
      window.matchMedia('(hover: none)'),
    ];
    const onChange = () => setCoarsePointer(isCoarsePointer());
    queries.forEach((q) => q.addEventListener('change', onChange));
    return () => queries.forEach((q) => q.removeEventListener('change', onChange));
  }, []);

  const touchEnabled =
    settings.touchMode === 'on' ||
    (settings.touchMode === 'auto' && coarsePointer);

  const getInput = useCallback(() => gameRef.current?.input ?? null, []);
  const gyro = useGyroSteering(settings, getInput);

  useEffect(() => {
    if (!containerRef.current) return;
    const game = new Game(containerRef.current, setHud);
    gameRef.current = game;
    let cancelled = false;
    game.init().catch((error) => {
      if (!cancelled) console.error('Failed to start game', error);
    });
    return () => {
      cancelled = true;
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  const blurActive = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };
  const handleStart = useCallback(() => {
    blurActive();
    // Tilt is the primary mobile steering: on iOS ask for motion
    // permission from this tap so first-time players get gyro straight
    // away instead of silently landing on the button fallback.
    if (
      touchEnabled &&
      settings.steering === 'gyro' &&
      gyro.needsPermission &&
      gyro.status === 'permission-needed'
    ) {
      void gyro.requestPermission().then(() => {
        gameRef.current?.startDriving();
      });
      return;
    }
    gameRef.current?.startDriving();
  }, [touchEnabled, settings.steering, gyro]);
  const handleRestart = useCallback(() => {
    blurActive();
    gameRef.current?.restart();
  }, []);
  const handleMainMenu = useCallback(() => {
    blurActive();
    gameRef.current?.toMainMenu();
  }, []);
  const handlePause = useCallback(() => gameRef.current?.togglePause(), []);
  const handleCamera = useCallback(() => gameRef.current?.toggleCamera(), []);
  const handleResetToRoad = useCallback(
    () => gameRef.current?.resetToRoad(),
    [],
  );

  const showOverlay = hud.phase !== 'driving' && hud.phase !== 'gameover';

  return (
    <div className={`app${touchEnabled ? ' touch-ui' : ''}`}>
      <div ref={containerRef} className="game-container" />
      {(hud.phase === 'driving' || hud.phase === 'gameover') && <Hud hud={hud} />}
      {touchEnabled && hud.phase === 'driving' && (
        <TouchControls
          settings={settings}
          gyroStatus={gyro.status}
          getInput={getInput}
          onPause={handlePause}
          onCamera={handleCamera}
        />
      )}
      {hud.phase === 'gameover' && (
        <GameOverOverlay hud={hud} onRestart={handleRestart} onMainMenu={handleMainMenu} />
      )}
      {showOverlay && (
        <StartOverlay
          loading={hud.phase === 'loading'}
          paused={hud.phase === 'paused'}
          touchEnabled={touchEnabled}
          settings={settings}
          onSettingsChange={setSettings}
          gyroStatus={gyro.status}
          gyroNeedsPermission={gyro.needsPermission}
          onRequestGyroPermission={gyro.requestPermission}
          onCalibrateGyro={gyro.calibrate}
          onStart={handleStart}
          onMainMenu={handleMainMenu}
          onResetToRoad={handleResetToRoad}
        />
      )}
    </div>
  );
}
