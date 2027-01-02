import { CONFIG } from './config';
import { PlayerTrafficInfo, signedDelta } from '../traffic/TrafficVehicle';

/**
 * Near-miss scoring: reward close, fast passes through traffic — the
 * core No Hesi loop. Modular and rendering-free so future scoring
 * (combos, difficulty multipliers, leaderboards) can build on the
 * events it emits.
 *
 * Rules (precise):
 *  - A pass is "armed" when a traffic vehicle is ahead of the player
 *    (player approaching from behind). Traffic overtaking the player
 *    never arms, so it can never score.
 *  - While longitudinally alongside, the minimum mirror-to-mirror
 *    lateral clearance (dimension-aware: |Δlateral| − half widths)
 *    and the closing speed are recorded.
 *  - When the player fully clears the vehicle, it scores iff:
 *      clearance <= CONFIG.nearMiss.maxClearanceM (1.15 m — ordinary
 *        distant overtakes in the next lane have ~1.7 m+ clearance),
 *      closing speed >= 7 m/s (~25 km/h — slow passes don't count),
 *      player speed >= 22 m/s (~80 km/h).
 *  - Once per vehicle per pass: after scoring (or a non-scoring pass)
 *    the vehicle must end up far ahead again (> 60 m, e.g. next lap or
 *    a respawn with a new activationId) before it can score again —
 *    weaving beside the same car cannot farm points.
 *  - Points scale with closeness and closing speed; chained near
 *    misses within the combo window raise a x1..x5 multiplier.
 *  - A collision can never also be a near miss: Game checks collision
 *    first and skips this system on the crash frame, and a pass only
 *    completes when the player has fully cleared the vehicle.
 */

export interface NearMissEvent {
  /** Monotonic id (HUD animation key). */
  id: number;
  /** Vehicle that was passed (lets ScoringSystem avoid double-paying
   *  the same pass as a plain overtake). */
  vehicle: NearMissVehicle;
  /** BASE points (combo applied, difficulty multiplier NOT yet —
   *  ScoringSystem applies it in one place). */
  points: number;
  /** Combo multiplier applied (1..maxCombo). */
  combo: number;
  /** Closest mirror-to-mirror clearance during the pass (m). */
  clearanceM: number;
  /** Closing speed during the pass (km/h). */
  relativeSpeedKmh: number;
}

/** Minimal vehicle shape the system needs (TrafficVehicle satisfies it). */
export interface NearMissVehicle {
  active: boolean;
  distance: number;
  lateral: number;
  speed: number;
  length: number;
  width: number;
  activationId: number;
}

interface Track {
  activationId: number;
  /** Player is behind and approaching (pass in progress). */
  armed: boolean;
  /** Scored (or passed) — locked until far ahead again. */
  locked: boolean;
  minClearance: number;
  maxRelativeSpeed: number;
}

export class NearMissSystem {
  /** Run stats (mirrored into RunStats by Game). */
  count = 0;
  bestCombo = 0;
  totalPoints = 0;

  private readonly tracks = new Map<NearMissVehicle, Track>();
  private combo = 0;
  private comboTimer = 0;
  private eventSeq = 0;

  reset(): void {
    this.count = 0;
    this.bestCombo = 0;
    this.totalPoints = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.tracks.clear();
  }

  /** Any traffic contact breaks the combo chain (count/best kept). */
  resetCombo(): void {
    this.combo = 0;
    this.comboTimer = 0;
  }

  /** Current combo multiplier (decays to 0 when the window lapses). */
  get currentCombo(): number {
    return this.comboTimer > 0 ? this.combo : 0;
  }

  /** Seconds left to chain the next near miss (0 = no combo). */
  get comboTimeLeft(): number {
    return Math.max(0, this.comboTimer);
  }

  /** Combo timer as a 0..1 fraction of the window (HUD bar). */
  get comboTimerFraction(): number {
    return this.comboTimer > 0
      ? Math.min(1, this.comboTimer / CONFIG.nearMiss.comboWindowSeconds)
      : 0;
  }

  /**
   * A clean overtake keeps the chain alive a little longer without
   * raising it: timer becomes at least `seconds` (never shortened).
   * Only near misses increment the multiplier.
   */
  refreshCombo(seconds: number): void {
    if (this.combo > 0 && this.comboTimer > 0) {
      this.comboTimer = Math.max(this.comboTimer, seconds);
    }
  }

  /** Contact with a vehicle voids any pass in progress against it. */
  invalidate(vehicle: NearMissVehicle): void {
    const track = this.tracks.get(vehicle);
    if (track) {
      track.armed = false;
      track.locked = true;
    }
  }

  /**
   * Advance one frame. Returns a NearMissEvent if a pass completed and
   * scored this frame, else null. (At most one event per frame is
   * surfaced; simultaneous completions are merged into the best one —
   * in practice passes complete frames apart.)
   */
  update(
    dt: number,
    player: PlayerTrafficInfo,
    vehicles: NearMissVehicle[],
    loopLength: number,
  ): NearMissEvent | null {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    const cfg = CONFIG.nearMiss;
    let best: NearMissEvent | null = null;

    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      let track = this.tracks.get(vehicle);
      if (!track || track.activationId !== vehicle.activationId) {
        track = {
          activationId: vehicle.activationId,
          armed: false, locked: false,
          minClearance: Infinity, maxRelativeSpeed: 0,
        };
        this.tracks.set(vehicle, track);
      }

      // Longitudinal offset: + = vehicle ahead of the player.
      const delta = signedDelta(vehicle.distance, player.roadDistance, loopLength);
      const halfLengths = (vehicle.length + player.length) / 2;

      if (track.locked) {
        // Re-arm only once the vehicle is far ahead again (next lap /
        // fresh encounter), never by weaving beside it.
        if (delta > 60) {
          track.locked = false;
          track.armed = false;
          track.minClearance = Infinity;
          track.maxRelativeSpeed = 0;
        }
        continue;
      }

      if (!track.armed) {
        // Arm while approaching from behind, before drawing alongside.
        if (delta > halfLengths + 2 && delta < 160) {
          track.armed = true;
          track.minClearance = Infinity;
          track.maxRelativeSpeed = 0;
        }
        continue;
      }

      // Armed: record the closest, fastest moment alongside.
      if (Math.abs(delta) <= halfLengths + 2) {
        const clearance =
          Math.abs(vehicle.lateral - player.lateralOffset) -
          (vehicle.width + player.width) / 2;
        if (clearance < track.minClearance) track.minClearance = clearance;
        const relative = player.speedMs - vehicle.speed;
        if (relative > track.maxRelativeSpeed) track.maxRelativeSpeed = relative;
      } else if (delta > halfLengths + 25) {
        // Vehicle pulled away / player backed off: pass abandoned.
        track.armed = false;
        continue;
      }

      // Pass complete: player fully clear ahead of the vehicle.
      if (delta < -(halfLengths + 1)) {
        track.armed = false;
        track.locked = true;
        const clearance = track.minClearance;
        const relative = track.maxRelativeSpeed;
        if (
          clearance <= cfg.maxClearanceM &&
          clearance > -0.05 &&
          relative >= cfg.minRelativeSpeedMs &&
          player.speedMs >= cfg.minPlayerSpeedMs
        ) {
          const event = this.award(vehicle, clearance, relative);
          if (!best || event.points > best.points) best = event;
        }
      }
    }
    return best;
  }

  private award(vehicle: NearMissVehicle, clearance: number, relativeSpeedMs: number): NearMissEvent {
    const cfg = CONFIG.nearMiss;
    this.combo = this.comboTimer > 0
      ? Math.min(cfg.maxCombo, this.combo + 1)
      : 1;
    this.comboTimer = cfg.comboWindowSeconds;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;

    // Base points: closeness dominates, closing speed adds spice.
    const closeness = 1 - Math.max(0, clearance) / cfg.maxClearanceM;
    const speedBonus = Math.min(50, Math.max(0, relativeSpeedMs * 3.6 - 25) * 0.9);
    const base = 40 + closeness * 90 + speedBonus;
    const points = Math.round((base * this.combo) / 5) * 5;

    this.count++;
    this.totalPoints += points;
    return {
      id: ++this.eventSeq,
      vehicle,
      points,
      combo: this.combo,
      clearanceM: clearance,
      relativeSpeedKmh: relativeSpeedMs * 3.6,
    };
  }
}
