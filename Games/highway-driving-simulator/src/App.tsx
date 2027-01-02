import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import type { HudSnapshot } from './game/GameState';
import type { Difficulty } from './game/difficulty';
import { Hud } from './ui/Hud';
import { StartOverlay } from './ui/StartOverlay';
import { GameOverOverlay } from './ui/GameOverOverlay';
import { TouchControls } from './ui/TouchControls';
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
    nearMissId: 0,
    nearMissPoints: 0,
    nearMissCombo: 0,
    nearMissCount: 0,
    bestCombo: 0,
    selectedDifficulty: 'medium',
    runDifficulty: 'medium',
    bests: {
      easy: { score: 0, distanceM: 0 },
      medium: { score: 0, distanceM: 0 },
      hard: { score: 0, distanceM: 0 },
    },
    newBest: false,
    contactId: 0,
    contactSeverity: null,
    scoreMultiplier: 2,
    combo: 0,
    comboTimerFraction: 0,
    streakSeconds: 0,
    streakId: 0,
    streakPoints: 0,
    streakEventSeconds: 0,
    overtakeCount: 0,
    averageSpeedKmh: 0,
    breakdown: { distance: 0, speed: 0, overtake: 0, nearMiss: 0, streak: 0 },
    records: {
      highestScore: 0, longestDistanceM: 0, highestSpeedKmh: 0,
      highestCombo: 0, totalNearMisses: 0, totalOvertakes: 0, totalRuns: 0,
    },
    newOverallBest: false,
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
    gameRef.current?.startDriving();
  }, []);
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
  const handleDifficultyChange = useCallback((difficulty: Difficulty) => {
    gameRef.current?.setDifficulty(difficulty);
  }, []);

  const showOverlay = hud.phase !== 'driving' && hud.phase !== 'gameover';

  return (
    <div className={`app${touchEnabled ? ' touch-ui' : ''}`}>
      <div ref={containerRef} className="game-container" />
      {(hud.phase === 'driving' || hud.phase === 'gameover') && <Hud hud={hud} />}
      {touchEnabled && hud.phase === 'driving' && (
        <TouchControls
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
          difficulty={hud.selectedDifficulty}
          runDifficulty={hud.runDifficulty}
          bests={hud.bests}
          records={hud.records}
          onDifficultyChange={handleDifficultyChange}
          onStart={handleStart}
          onMainMenu={handleMainMenu}
          onResetToRoad={handleResetToRoad}
        />
      )}
    </div>
  );
}
