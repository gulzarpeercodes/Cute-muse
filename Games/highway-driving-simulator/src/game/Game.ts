import { Renderer } from '../rendering/Renderer';
import { Environment } from '../environment/Environment';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { VehicleController } from '../vehicle/VehicleController';
import { InputManager } from '../input/InputManager';
import { CameraRig } from '../camera/CameraRig';
import { GameState, HudSnapshot } from './GameState';
import { clamp } from '../utils/math';
import { PLAYER_LENGTH, PLAYER_WIDTH, TrafficSystem } from '../traffic/TrafficSystem';
import { ScoringSystem, ScoredNearMiss, StreakEvent } from './ScoringSystem';
import { ImpactSound } from './ImpactSound';
import {
  Difficulty,
  DifficultyData,
  difficultyScoreMultiplier,
  loadDifficultyData,
  recordRun,
  saveDifficultyData,
} from './difficulty';

/**
 * Top-level game orchestration: builds the world, runs the fixed-timestep
 * simulation loop, and bridges state to the React HUD.
 *
 * Simulation state lives in GameState (plain data, network-ready later);
 * Three.js objects only mirror it. Rendering, physics, environment,
 * vehicle, input and camera are separate systems wired together here.
 */
export class Game {
  readonly state = new GameState();
  private readonly renderer: Renderer;
  private readonly environment: Environment;
  /** Unified keyboard + touch input (UI writes touch axes here). */
  readonly input = new InputManager();
  private readonly cameraRig: CameraRig;
  private physics: PhysicsWorld | null = null;
  private vehicle: VehicleController | null = null;
  /** Milestone 02 AI traffic (kinematic, pooled). Public for tests/debug. */
  traffic: TrafficSystem | null = null;
  /** Milestone 04 scoring: distance/speed/overtake/near-miss/streak,
   *  difficulty multiplier applied inside. Public for tests/debug. */
  readonly scoring = new ScoringSystem();
  /** Near-miss subsystem (alias of scoring.nearMiss, for tests). */
  readonly nearMiss = this.scoring.nearMiss;
  private lastNearMiss: ScoredNearMiss | null = null;
  private lastStreak: StreakEvent | null = null;
  private readonly impactSound = new ImpactSound();
  private lastContact: { id: number; severity: 'minor' | 'moderate' | 'heavy' } | null = null;
  private gameOverReason: 'boundary' | 'traffic' = 'boundary';
  /** Selected difficulty + per-difficulty bests (persisted). Public for tests. */
  readonly difficultyData: DifficultyData = loadDifficultyData();
  /** Difficulty the current / just-finished run uses. */
  runDifficulty: Difficulty = this.difficultyData.difficulty;
  private newBest = false;
  private newOverallBest = false;
  /** Smoothed speedometer value (km/h) so the readout doesn't jitter. */
  private displaySpeedKmh = 0;

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private fpsSmoothed = 60;
  private disposed = false;
  /** Demo mode (?demo=1): auto-start + auto-accelerate, for screenshots/tests.
   *  ?demo=crash also steers into the guardrail to exercise game over. */
  private readonly demoMode: boolean;
  private readonly demoCrash: boolean;

  constructor(
    container: HTMLElement,
    private readonly onHud: (snapshot: HudSnapshot) => void,
  ) {
    const params = new URLSearchParams(window.location.search);
    this.demoMode = params.has('demo');
    this.demoCrash = params.get('demo') === 'crash';
    this.renderer = new Renderer(container);
    this.environment = new Environment(this.renderer.scene);
    this.cameraRig = new CameraRig(this.renderer.camera);
  }

  async init(): Promise<void> {
    // Write back immediately so a v1->v2 records migration (best
    // scaling) is persisted exactly once, even if the player never
    // changes difficulty or finishes a run this session.
    saveDifficultyData(this.difficultyData);
    this.physics = await PhysicsWorld.create();
    this.environment.registerColliders(this.physics);
    this.vehicle = new VehicleController(
      this.physics,
      this.environment.spline,
      this.state.vehicle,
    );
    this.renderer.scene.add(this.vehicle.model.group);
    this.traffic = new TrafficSystem(this.environment.spline);
    this.renderer.scene.add(this.traffic.group);
    // Menu backdrop traffic already runs at the saved difficulty.
    this.traffic.setDensity(this.difficultyData.difficulty);
    this.scoring.reset(difficultyScoreMultiplier(this.runDifficulty));
    this.traffic.reset(this.state.vehicle);
    this.cameraRig.snapTo(this.state.vehicle);
    this.state.phase = this.demoMode ? 'driving' : 'menu';
    this.emitHud();
    // Test/debug hook: lets automated checks inspect simulation state.
    (window as unknown as { __highwayGame?: Game }).__highwayGame = this;

    this.lastTime = performance.now();
    const loop = (time: number) => {
      if (this.disposed) return;
      this.frame(time);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  /**
   * Menu difficulty selector. Persists the choice immediately. In the
   * menu the backdrop traffic re-populates at the new density so the
   * difference is visible before starting; mid-run (pause) the choice
   * is only recorded and applies to the next run / restart — vehicles
   * never pop in or out around the player.
   */
  setDifficulty(difficulty: Difficulty): void {
    this.difficultyData.difficulty = difficulty;
    saveDifficultyData(this.difficultyData);
    if (this.state.phase === 'menu' && this.traffic) {
      this.traffic.setDensity(difficulty);
      this.traffic.reset(this.state.vehicle);
    }
    this.emitHud();
  }

  /** Apply the selected difficulty to a run that is about to start. */
  private applySelectedDifficulty(): void {
    this.runDifficulty = this.difficultyData.difficulty;
    this.newBest = false;
    this.newOverallBest = false;
    this.traffic?.setDensity(this.runDifficulty);
    // Fresh scoring at this difficulty's multiplier.
    this.scoring.reset(difficultyScoreMultiplier(this.runDifficulty));
    this.lastNearMiss = null;
    this.lastStreak = null;
    this.syncRunStats();
  }

  startDriving(): void {
    this.input.resetTouch();
    if (this.state.phase === 'menu') {
      this.state.resetRun();
      this.applySelectedDifficulty();
      // Fresh traffic distribution for the run (menu traffic was ambient).
      this.traffic?.reset(this.state.vehicle);
      this.state.phase = 'driving';
      this.emitHud();
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'driving';
      this.emitHud();
    }
  }

  /** Game-over Restart button: fresh run from the start line. */
  restart(): void {
    if (!this.vehicle) return;
    this.input.resetTouch();
    this.vehicle.controlsEnabled = true;
    this.vehicle.resetToStart();
    this.state.resetRun();
    this.lastContact = null;
    // Restart keeps the selected difficulty (including a change made
    // from the pause menu, which applies from this run).
    this.applySelectedDifficulty();
    this.traffic?.reset(this.state.vehicle);
    this.cameraRig.snapTo(this.state.vehicle);
    this.state.phase = 'driving';
    this.emitHud();
  }

  /** Game-over Main menu button: reset everything, back to the title. */
  toMainMenu(): void {
    if (!this.vehicle) return;
    this.input.resetTouch();
    this.vehicle.controlsEnabled = true;
    this.vehicle.resetToStart();
    this.state.resetRun();
    this.scoring.reset(difficultyScoreMultiplier(this.difficultyData.difficulty));
    this.lastNearMiss = null;
    this.lastStreak = null;
    this.lastContact = null;
    this.newBest = false;
    this.newOverallBest = false;
    this.traffic?.setDensity(this.difficultyData.difficulty);
    this.traffic?.reset(this.state.vehicle);
    this.cameraRig.snapTo(this.state.vehicle);
    this.state.phase = 'menu';
    this.emitHud();
  }

  /** Pause/resume from the touch pause button (same as Esc/P). */
  togglePause(): void {
    if (this.state.phase === 'driving') {
      this.state.phase = 'paused';
      this.input.resetTouch();
      this.emitHud();
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'driving';
      this.emitHud();
    }
  }

  /** Camera toggle (C key and touch camera button share this path). */
  toggleCamera(): void {
    if (this.state.phase !== 'driving') return;
    this.cameraRig.toggleMode();
    this.vehicle?.model.setHoodCameraMode(this.cameraRig.mode === 'hood');
  }

  /** Reset-to-road from the pause menu (same as R). */
  resetToRoad(): void {
    if (!this.vehicle) return;
    if (this.state.phase !== 'driving' && this.state.phase !== 'paused') return;
    this.vehicle.resetToRoad();
    this.traffic?.clearNearPlayer(this.state.vehicle);
    this.cameraRig.snapTo(this.state.vehicle);
  }

  private triggerGameOver(reason: 'boundary' | 'traffic' = 'boundary'): void {
    if (this.state.phase !== 'driving' || !this.vehicle) return;
    this.gameOverReason = reason;
    this.state.phase = 'gameover';
    // Freeze scoring first: no points may accrue after game over.
    this.scoring.finish();
    this.syncRunStats();
    // Per-difficulty best + lifetime records, exactly once per run.
    const recorded = recordRun(this.difficultyData, this.runDifficulty, {
      score: this.state.run.score,
      distanceM: this.state.run.distanceM,
      maxSpeedKmh: this.state.run.maxSpeedKmh,
      bestCombo: this.state.run.bestCombo,
      nearMissCount: this.state.run.nearMissCount,
      overtakeCount: this.state.run.overtakeCount,
    });
    this.newBest = recorded.newBest;
    this.newOverallBest = recorded.newOverallBest;
    saveDifficultyData(this.difficultyData);
    // Touch controls stop immediately; nothing may stay stuck on.
    this.input.resetTouch();
    // Stop accepting driving inputs; the car brakes to a halt on its own.
    this.vehicle.controlsEnabled = false;
    this.emitHud();
  }

  private frame(time: number): void {
    const rawDt = (time - this.lastTime) / 1000;
    const dt = clamp(rawDt, 0, 0.05);
    this.lastTime = time;
    // Touch smoothing (steering-button ramp/return) uses
    // real elapsed time so controls feel responsive even if the frame
    // rate dips; physics keeps the clamped dt for stability.
    if (this.state.phase === 'driving') this.input.update(clamp(rawDt, 0, 1));
    if (dt > 0) this.fpsSmoothed = this.fpsSmoothed * 0.95 + (1 / dt) * 0.05;

    // Menu / pause transitions from keyboard.
    if (this.state.phase === 'menu' && this.input.confirmRequested) this.startDriving();
    if (this.input.pauseToggleRequested) {
      if (this.state.phase === 'driving') {
        this.state.phase = 'paused';
        this.input.resetTouch();
      } else if (this.state.phase === 'paused') this.state.phase = 'driving';
      this.emitHud();
    }
    if (this.input.cameraToggleRequested) this.toggleCamera();
    if (this.input.resetRequested && this.vehicle && this.state.phase === 'driving') {
      this.vehicle.resetToRoad();
      this.traffic?.clearNearPlayer(this.state.vehicle);
      this.cameraRig.snapTo(this.state.vehicle);
    }

    const simulating =
      (this.state.phase === 'driving' || this.state.phase === 'gameover') &&
      this.physics &&
      this.vehicle;
    if (simulating && this.physics && this.vehicle) {
      const driveInput =
        this.state.phase === 'driving' && this.demoMode
          ? {
              throttle: 1,
              brake: 0,
              steer: this.demoCrash && this.state.elapsedSeconds > 2.5 ? -1 : 0,
              handbrake: false,
            }
          : this.input.input;

      // Fixed-timestep physics at 120 Hz regardless of display refresh
      // rate: two substeps per 60 Hz tick keep the car from tunnelling
      // through guardrails or bouncing on road-deck seams at top speed.
      this.accumulator += dt;
      const step = 1 / 120;
      let steps = 0;
      while (this.accumulator >= step && steps < 8) {
        this.vehicle.fixedUpdate(step, driveInput);
        this.physics.step();
        const crashed = this.vehicle.postStep(step);
        if (crashed) this.triggerGameOver();
        if (this.state.phase === 'driving') this.updateRunStats(step);
        this.accumulator -= step;
        steps++;
      }
      if (steps === 8) this.accumulator = 0; // drop backlog after a hitch
      if (this.state.phase === 'driving') this.state.elapsedSeconds += dt;
    }

    // Traffic runs in menu (ambient), driving and game-over (world keeps
    // moving); pause freezes it. Collision only counts while driving.
    if (this.traffic && this.state.phase !== 'paused' && this.state.phase !== 'loading') {
      const contact = this.traffic.update(dt, this.state.vehicle, this.state.phase === 'driving');
      if (contact) {
        this.lastContact = { id: contact.id, severity: contact.info.severity };
        // ANY traffic contact (even a scrape) resets combo + streak
        // and voids the pass against that vehicle.
        this.scoring.notifyContact(contact.vehicle);
        const strength =
          contact.info.severity === 'heavy' ? 1 :
          contact.info.severity === 'moderate' ? 0.55 : 0.28;
        this.cameraRig.addImpactShake(strength);
        this.impactSound.play(contact.info.severity);
        if (contact.info.severity === 'heavy') {
          this.triggerGameOver('traffic');
        } else if (this.vehicle) {
          // Minor/moderate: scrub, push away, wobble — run continues.
          this.vehicle.applyImpact({
            severity: contact.info.severity,
            closingSpeed: contact.info.closingSpeed,
            trafficSpeed: contact.vehicle.speed,
            rearImpact: contact.info.rearImpact,
            pushLateral: contact.info.normalLateral >= 0 ? -1 : 1,
          });
          // Traffic flinches away too, so cars never stick together.
          contact.vehicle.nudgeVelocity +=
            (contact.info.normalLateral >= 0 ? 1 : -1) *
            (contact.info.severity === 'moderate' ? 0.9 : 0.5);
        }
        this.emitHud();
      }
      if (this.state.phase === 'driving' && !contact) {
        // Pass scoring (near miss + clean overtake): only while
        // driving, never on a contact frame — a collision can never
        // also pay out as a pass.
        const passes = this.scoring.updatePasses(
          dt,
          {
            roadDistance: this.state.vehicle.roadDistance,
            lateralOffset: this.state.vehicle.lateralOffset,
            speedMs: this.state.vehicle.speedMs,
            length: PLAYER_LENGTH,
            width: PLAYER_WIDTH,
          },
          this.traffic.vehicles,
          this.traffic.loopLength,
        );
        if (passes.nearMiss || passes.overtakesCompleted > 0) {
          if (passes.nearMiss) this.lastNearMiss = passes.nearMiss;
          this.syncRunStats();
          this.emitHud(); // popup immediately, not on the 15 Hz tick
        }
      }
    }

    this.cameraRig.update(dt, this.state.vehicle);
    this.environment.update(dt, this.state.vehicle.position);
    this.renderer.render();
    this.input.endFrame();

    this.hudTimer += dt;
    if (this.hudTimer >= 1 / 15) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  /** Driving accrual via ScoringSystem (dt-scaled, multiplier inside). */
  private updateRunStats(dt: number): void {
    const streak = this.scoring.updateDriving(dt, this.state.vehicle.speedMs);
    if (streak) {
      this.lastStreak = streak;
      this.emitHud();
    }
    this.syncRunStats();
  }

  /** Mirror ScoringSystem stats into GameState.run for HUD/results. */
  private syncRunStats(): void {
    const run = this.state.run;
    run.score = this.scoring.score;
    run.distanceM = this.scoring.distanceM;
    run.maxSpeedKmh = this.scoring.maxSpeedKmh;
    run.averageSpeedKmh = this.scoring.averageSpeedKmh;
    run.elapsedSeconds = this.scoring.elapsedSeconds;
    run.nearMissCount = this.scoring.nearMissCount;
    run.overtakeCount = this.scoring.overtakeCount;
    run.bestCombo = this.scoring.bestCombo;
    run.breakdown = { ...this.scoring.breakdown };
  }

  private emitHud(): void {
    const speed = this.state.vehicle.speedMs;
    // Smooth the speedometer (fast attack, no jitter); the exact
    // physics speed still drives scoring/records.
    const targetKmh = Math.abs(speed) * 3.6;
    this.displaySpeedKmh += (targetKmh - this.displaySpeedKmh) * 0.45;
    if (Math.abs(targetKmh - this.displaySpeedKmh) < 0.4) {
      this.displaySpeedKmh = targetKmh;
    }
    this.onHud({
      phase: this.state.phase,
      speedKmh: this.displaySpeedKmh,
      gear: speed > 0.3 ? 'D' : speed < -0.3 ? 'R' : 'N',
      fps: Math.round(this.fpsSmoothed),
      score: Math.floor(this.state.run.score),
      distanceM: Math.floor(this.state.run.distanceM),
      maxSpeedKmh: Math.round(this.state.run.maxSpeedKmh),
      gameOverReason: this.gameOverReason,
      nearMissId: this.lastNearMiss?.id ?? 0,
      nearMissPoints: this.lastNearMiss?.finalPoints ?? 0,
      nearMissCombo: this.lastNearMiss?.combo ?? 0,
      nearMissCount: this.state.run.nearMissCount,
      bestCombo: this.state.run.bestCombo,
      selectedDifficulty: this.difficultyData.difficulty,
      runDifficulty: this.runDifficulty,
      bests: this.difficultyData.bests,
      newBest: this.newBest,
      contactId: this.lastContact?.id ?? 0,
      contactSeverity: this.lastContact?.severity ?? null,
      scoreMultiplier: difficultyScoreMultiplier(this.runDifficulty),
      combo: this.scoring.currentCombo,
      comboTimerFraction: this.scoring.comboTimerFraction,
      streakSeconds: Math.floor(this.scoring.streakSeconds),
      streakId: this.lastStreak?.id ?? 0,
      streakPoints: this.lastStreak?.points ?? 0,
      streakEventSeconds: this.lastStreak?.streakSeconds ?? 0,
      overtakeCount: this.state.run.overtakeCount,
      averageSpeedKmh: Math.round(this.state.run.averageSpeedKmh),
      breakdown: {
        distance: Math.floor(this.state.run.breakdown.distance),
        speed: Math.floor(this.state.run.breakdown.speed),
        overtake: Math.floor(this.state.run.breakdown.overtake),
        nearMiss: Math.floor(this.state.run.breakdown.nearMiss),
        streak: Math.floor(this.state.run.breakdown.streak),
      },
      records: this.difficultyData.records,
      newOverallBest: this.newOverallBest,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.input.dispose();
    this.physics?.dispose();
    this.renderer.dispose();
  }
}
