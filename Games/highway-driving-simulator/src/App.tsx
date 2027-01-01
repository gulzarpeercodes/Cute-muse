import { useCallback, useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import type { HudSnapshot } from './game/GameState';
import { Hud } from './ui/Hud';
import { StartOverlay } from './ui/StartOverlay';

/**
 * React shell: owns the canvas container and HUD state.
 * All 3D/game logic lives in src/game + systems; React only renders menus.
 */
export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'loading',
    speedKmh: 0,
    gear: 'N',
    fps: 0,
  });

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

  const handleStart = useCallback(() => {
    gameRef.current?.startDriving();
  }, []);

  const showOverlay = hud.phase !== 'driving';

  return (
    <div className="app">
      <div ref={containerRef} className="game-container" />
      {hud.phase === 'driving' && <Hud hud={hud} />}
      {showOverlay && (
        <StartOverlay
          loading={hud.phase === 'loading'}
          paused={hud.phase === 'paused'}
          onStart={handleStart}
        />
      )}
    </div>
  );
}
