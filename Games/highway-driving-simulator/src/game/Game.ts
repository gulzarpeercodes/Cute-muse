import { Renderer } from '../rendering/Renderer';
import { Environment } from '../environment/Environment';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { VehicleController } from '../vehicle/VehicleController';
import { InputManager } from '../input/InputManager';
import { CameraRig } from '../camera/CameraRig';
import { GameState, HudSnapshot } from './GameState';
import { clamp } from '../utils/math';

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
  private readonly input = new InputManager();
  private readonly cameraRig: CameraRig;
  private physics: PhysicsWorld | null = null;
  private vehicle: VehicleController | null = null;

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private fpsSmoothed = 60;
  private disposed = false;
  /** Demo mode (?demo=1): auto-start + auto-accelerate, for screenshots/tests. */
  private readonly demoMode: boolean;

  constructor(
    container: HTMLElement,
    private readonly onHud: (snapshot: HudSnapshot) => void,
  ) {
    this.demoMode = new URLSearchParams(window.location.search).has('demo');
    this.renderer = new Renderer(container);
    this.environment = new Environment(this.renderer.scene);
    this.cameraRig = new CameraRig(this.renderer.camera);
  }

  async init(): Promise<void> {
    this.physics = await PhysicsWorld.create();
    this.environment.registerColliders(this.physics);
    this.vehicle = new VehicleController(
      this.physics,
      this.environment.spline,
      this.state.vehicle,
    );
    this.renderer.scene.add(this.vehicle.model.group);
    this.cameraRig.snapTo(this.state.vehicle);
    this.state.phase = this.demoMode ? 'driving' : 'menu';
    this.emitHud();

    this.lastTime = performance.now();
    const loop = (time: number) => {
      if (this.disposed) return;
      this.frame(time);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  startDriving(): void {
    if (this.state.phase === 'menu' || this.state.phase === 'paused') {
      this.state.phase = 'driving';
      this.emitHud();
    }
  }

  private frame(time: number): void {
    const dt = clamp((time - this.lastTime) / 1000, 0, 0.05);
    this.lastTime = time;
    if (dt > 0) this.fpsSmoothed = this.fpsSmoothed * 0.95 + (1 / dt) * 0.05;

    // Menu / pause transitions from keyboard.
    if (this.state.phase === 'menu' && this.input.confirmRequested) this.startDriving();
    if (this.input.pauseToggleRequested) {
      if (this.state.phase === 'driving') this.state.phase = 'paused';
      else if (this.state.phase === 'paused') this.state.phase = 'driving';
      this.emitHud();
    }
    if (this.input.cameraToggleRequested && this.state.phase === 'driving') {
      this.cameraRig.toggleMode();
    }
    if (this.input.resetRequested && this.vehicle && this.state.phase === 'driving') {
      this.vehicle.resetToRoad();
      this.cameraRig.snapTo(this.state.vehicle);
    }

    if (this.state.phase === 'driving' && this.physics && this.vehicle) {
      const driveInput = this.demoMode
        ? { throttle: 1, brake: 0, steer: 0, handbrake: false }
        : this.input.input;

      // Fixed-timestep physics (60 Hz) regardless of display refresh rate.
      this.accumulator += dt;
      const step = 1 / 60;
      let steps = 0;
      while (this.accumulator >= step && steps < 4) {
        this.vehicle.fixedUpdate(step, driveInput);
        this.physics.step();
        this.vehicle.postStep(step);
        this.accumulator -= step;
        steps++;
      }
      if (steps === 4) this.accumulator = 0; // drop backlog after a hitch
      this.state.elapsedSeconds += dt;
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

  private emitHud(): void {
    const speed = this.state.vehicle.speedMs;
    this.onHud({
      phase: this.state.phase,
      speedKmh: Math.round(Math.abs(speed) * 3.6),
      gear: speed > 0.3 ? 'D' : speed < -0.3 ? 'R' : 'N',
      fps: Math.round(this.fpsSmoothed),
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
