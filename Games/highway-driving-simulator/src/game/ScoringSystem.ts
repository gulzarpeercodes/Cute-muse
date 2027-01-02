import { CONFIG } from './config';
import { NearMissEvent, NearMissSystem, NearMissVehicle } from './NearMissSystem';
import { PlayerTrafficInfo, signedDelta } from '../traffic/TrafficVehicle';

/**
 * Milestone 04 modular scoring: every point in a run flows through
 * here, and the difficulty multiplier (easy x1 / medium x2 / hard x3)
 * is applied in exactly one place (`addPoints`), so the HUD score,
 * popups, results breakdown and stored records always agree.
 *
 * Point sources (base values in CONFIG.scoring / CONFIG.nearMiss):
 *  - Distance: 1 pt per metre of FORWARD travel (reversing earns
 *    nothing, so back-and-forth farming is impossible).
 *  - High-speed bonus: continuous above 100 km/h, integrated over
 *    time — frame-rate independent by construction (dt-scaled).
 *  - Clean overtake: fully passing a traffic vehicle you approached
 *    from behind, within ~1.5 lanes laterally, at >= ~60 km/h with
 *    real closing speed. 25 base pts, once per vehicle per pass.
 *  - Near miss: existing NearMissSystem detection (close + fast);
 *    a near-miss pass also counts as an overtake in the stats but
 *    pays ONLY the (larger) near-miss award, never both.
 *  - Speed streak: holding >= 140 km/h earns a milestone bonus every
 *    5 s (50, 75, 100, ... base pts); dropping below 125 km/h or any
 *    traffic contact breaks the streak.
 *
 * Combo (x1..x5) is owned by NearMissSystem: only near misses raise
 * it, clean overtakes refresh its timer a little, and it resets on
 * ANY traffic contact, on timeout, or after sustained low speed.
 *
 * Anti-farm / reliability: passes arm only when approaching from
 * behind (traffic passing the player never scores), lock after
 * completion until the vehicle is far ahead again, and are voided by
 * contact with that vehicle. Once `finish()` is called (game over)
 * nothing accrues; Game simply never calls update while paused, so
 * pause cannot accrue either.
 */

export interface ScoreBreakdown {
  distance: number;
  speed: number;
  overtake: number;
  nearMiss: number;
  streak: number;
}

/** Near-miss event with final (difficulty-multiplied) points. */
export interface ScoredNearMiss extends NearMissEvent {
  /** Final points after the difficulty multiplier (popup value). */
  finalPoints: number;
}

export interface StreakEvent {
  id: number;
  /** Final points after the difficulty multiplier. */
  points: number;
  /** Streak length at this milestone (seconds). */
  streakSeconds: number;
}

export interface PassResult {
  nearMiss: ScoredNearMiss | null;
  /** Overtakes completed this frame (near-miss passes included). */
  overtakesCompleted: number;
  /** Final overtake points paid this frame (0 for near-miss passes). */
  overtakePoints: number;
}

interface OvertakeTrack {
  activationId: number;
  armed: boolean;
  locked: boolean;
  minLateral: number;
  minClearance: number;
  maxRelativeSpeed: number;
}

export class ScoringSystem {
  readonly nearMiss = new NearMissSystem();
  readonly breakdown: ScoreBreakdown = {
    distance: 0, speed: 0, overtake: 0, nearMiss: 0, streak: 0,
  };
  distanceM = 0;
  elapsedSeconds = 0;
  maxSpeedKmh = 0;
  overtakeCount = 0;
  /** Current continuous time at/above streak speed (seconds). */
  streakSeconds = 0;
  bestStreakSeconds = 0;

  private multiplier = 1;
  private finished = false;
  private streakMilestonesPaid = 0;
  private streakEventSeq = 0;
  private lowSpeedSeconds = 0;
  private readonly overtakeTracks = new Map<NearMissVehicle, OvertakeTrack>();

  /** Total run score (final, difficulty multiplier included). */
  get score(): number {
    const b = this.breakdown;
    return b.distance + b.speed + b.overtake + b.nearMiss + b.streak;
  }

  get nearMissCount(): number {
    return this.nearMiss.count;
  }

  get bestCombo(): number {
    return this.nearMiss.bestCombo;
  }

  get currentCombo(): number {
    return this.nearMiss.currentCombo;
  }

  get comboTimerFraction(): number {
    return this.nearMiss.comboTimerFraction;
  }

  /** Average speed over the run so far (distance / elapsed), km/h. */
  get averageSpeedKmh(): number {
    return this.elapsedSeconds > 0.5
      ? (this.distanceM / this.elapsedSeconds) * 3.6
      : 0;
  }

  get scoreMultiplier(): number {
    return this.multiplier;
  }

  /** Fresh run at the given difficulty multiplier. Records untouched. */
  reset(multiplier: number): void {
    this.multiplier = multiplier;
    this.finished = false;
    this.breakdown.distance = 0;
    this.breakdown.speed = 0;
    this.breakdown.overtake = 0;
    this.breakdown.nearMiss = 0;
    this.breakdown.streak = 0;
    this.distanceM = 0;
    this.elapsedSeconds = 0;
    this.maxSpeedKmh = 0;
    this.overtakeCount = 0;
    this.streakSeconds = 0;
    this.bestStreakSeconds = 0;
    this.streakMilestonesPaid = 0;
    this.lowSpeedSeconds = 0;
    this.overtakeTracks.clear();
    this.nearMiss.reset();
  }

  /** Game over: freeze scoring — nothing accrues after this. */
  finish(): void {
    this.finished = true;
  }

  /** The single place base points become final points. */
  private addPoints(source: keyof ScoreBreakdown, basePoints: number): number {
    const finalPoints = basePoints * this.multiplier;
    this.breakdown[source] += finalPoints;
    return finalPoints;
  }

  /**
   * Per-step driving accrual (distance, speed bonus, streak, combo
   * low-speed reset). dt-scaled throughout: the same drive at 30 fps
   * and 144 fps earns the same points. Returns a streak milestone
   * event when one is paid.
   */
  updateDriving(dt: number, speedMs: number): StreakEvent | null {
    if (this.finished || dt <= 0) return null;
    const cfg = CONFIG.scoring;
    this.elapsedSeconds += dt;
    const speedKmh = Math.abs(speedMs) * 3.6;
    if (speedKmh > this.maxSpeedKmh) this.maxSpeedKmh = speedKmh;
    this.distanceM += Math.abs(speedMs) * dt;

    if (speedMs > 0) {
      this.addPoints('distance', speedMs * dt * cfg.distancePointsPerMetre);
      const over = speedKmh - cfg.speedBonusThresholdKmh;
      if (over > 0) {
        this.addPoints('speed', over * cfg.speedBonusPerKmhSecond * dt);
      }
    }

    // Combo dies if the player dawdles below near-miss speed.
    if (this.nearMiss.currentCombo > 0) {
      if (speedMs < CONFIG.nearMiss.minPlayerSpeedMs) {
        this.lowSpeedSeconds += dt;
        if (this.lowSpeedSeconds >= cfg.comboLowSpeedResetSeconds) {
          this.nearMiss.resetCombo();
          this.lowSpeedSeconds = 0;
        }
      } else {
        this.lowSpeedSeconds = 0;
      }
    }

    // Speed streak with hysteresis so hovering at the threshold
    // doesn't flicker it on and off.
    if (speedMs * 3.6 >= cfg.streakSpeedKmh) {
      this.streakSeconds += dt;
      if (this.streakSeconds > this.bestStreakSeconds) {
        this.bestStreakSeconds = this.streakSeconds;
      }
      const milestones = Math.floor(
        this.streakSeconds / cfg.streakMilestoneSeconds,
      );
      if (milestones > this.streakMilestonesPaid) {
        this.streakMilestonesPaid = milestones;
        const base = Math.min(
          cfg.streakMaxMilestonePoints,
          cfg.streakBasePoints + (milestones - 1) * 25,
        );
        const points = this.addPoints('streak', base);
        return {
          id: ++this.streakEventSeq,
          points: Math.round(points),
          streakSeconds: Math.floor(this.streakSeconds),
        };
      }
    } else if (speedMs * 3.6 < cfg.streakBreakKmh) {
      this.breakStreak();
    }
    return null;
  }

  private breakStreak(): void {
    this.streakSeconds = 0;
    this.streakMilestonesPaid = 0;
  }

  /** Any traffic contact: combo + streak reset, pass voided. */
  notifyContact(vehicle?: NearMissVehicle): void {
    this.nearMiss.resetCombo();
    this.breakStreak();
    this.lowSpeedSeconds = 0;
    if (vehicle) {
      this.nearMiss.invalidate(vehicle);
      const track = this.overtakeTracks.get(vehicle);
      if (track) {
        track.armed = false;
        track.locked = true;
      }
    }
  }

  /**
   * Per-frame pass detection: near misses (existing system) plus
   * clean overtakes. A pass that qualifies as a near miss counts in
   * the overtake stats but pays only the near-miss award.
   */
  updatePasses(
    dt: number,
    player: PlayerTrafficInfo,
    vehicles: NearMissVehicle[],
    loopLength: number,
  ): PassResult {
    const result: PassResult = {
      nearMiss: null, overtakesCompleted: 0, overtakePoints: 0,
    };
    if (this.finished) return result;

    const completed = this.updateOvertakes(player, vehicles, loopLength);
    const nearMissEvent = this.nearMiss.update(dt, player, vehicles, loopLength);

    for (const vehicle of completed) {
      result.overtakesCompleted++;
      this.overtakeCount++;
      if (nearMissEvent && nearMissEvent.vehicle === vehicle) {
        // Near-miss award replaces the overtake points for this pass.
        continue;
      }
      result.overtakePoints += this.addPoints(
        'overtake', CONFIG.scoring.overtakePoints,
      );
      // Clean overtakes keep a combo chain alive (but never raise it).
      this.nearMiss.refreshCombo(CONFIG.scoring.comboOvertakeRefreshSeconds);
    }

    if (nearMissEvent) {
      const finalPoints = this.addPoints('nearMiss', nearMissEvent.points);
      result.nearMiss = { ...nearMissEvent, finalPoints: Math.round(finalPoints) };
    }
    return result;
  }

  /** Returns vehicles whose clean overtake completed this frame. */
  private updateOvertakes(
    player: PlayerTrafficInfo,
    vehicles: NearMissVehicle[],
    loopLength: number,
  ): NearMissVehicle[] {
    const cfg = CONFIG.scoring;
    const completed: NearMissVehicle[] = [];
    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      let track = this.overtakeTracks.get(vehicle);
      if (!track || track.activationId !== vehicle.activationId) {
        track = {
          activationId: vehicle.activationId,
          armed: false, locked: false,
          minLateral: Infinity, minClearance: Infinity, maxRelativeSpeed: 0,
        };
        this.overtakeTracks.set(vehicle, track);
      }
      const delta = signedDelta(vehicle.distance, player.roadDistance, loopLength);
      const halfLengths = (vehicle.length + player.length) / 2;

      if (track.locked) {
        if (delta > 60) {
          track.locked = false;
          track.armed = false;
          track.minLateral = Infinity;
          track.minClearance = Infinity;
          track.maxRelativeSpeed = 0;
        }
        continue;
      }
      if (!track.armed) {
        if (delta > halfLengths + 2 && delta < 160) {
          track.armed = true;
          track.minLateral = Infinity;
          track.minClearance = Infinity;
          track.maxRelativeSpeed = 0;
        }
        continue;
      }
      if (Math.abs(delta) <= halfLengths + 2) {
        const lateral = Math.abs(vehicle.lateral - player.lateralOffset);
        if (lateral < track.minLateral) track.minLateral = lateral;
        const clearance = lateral - (vehicle.width + player.width) / 2;
        if (clearance < track.minClearance) track.minClearance = clearance;
        const relative = player.speedMs - vehicle.speed;
        if (relative > track.maxRelativeSpeed) track.maxRelativeSpeed = relative;
      } else if (delta > halfLengths + 25) {
        track.armed = false; // backed off / vehicle pulled away
        continue;
      }
      if (delta < -(halfLengths + 1)) {
        track.armed = false;
        track.locked = true;
        if (
          track.minLateral <= cfg.overtakeMaxLateralM &&
          track.minClearance > -0.05 &&
          track.maxRelativeSpeed >= cfg.overtakeMinRelativeSpeedMs &&
          player.speedMs >= cfg.overtakeMinPlayerSpeedMs
        ) {
          completed.push(vehicle);
        }
      }
    }
    return completed;
  }
}
