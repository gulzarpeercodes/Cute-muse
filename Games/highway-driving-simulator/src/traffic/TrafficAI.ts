import { DensitySettings } from '../game/config';
import { LaneManager } from './LaneManager';
import { PlayerTrafficInfo, TrafficVehicle, signedDelta } from './TrafficVehicle';

/**
 * Autonomous traffic behaviour on the five-lane carriageway.
 *
 * Every vehicle has a driver profile (aggression, gap preference,
 * accel comfort, overtaking patience, speed wander — see
 * TrafficVehicle.rollDriverProfile) so traffic feels like individual
 * drivers, not clones. Behaviour, in road space (arc-length + lateral,
 * so curves need no special handling):
 *
 *  - Car-following: desired gap from speed, driver caution, vehicle
 *    lengths and the density preset; smooth jerk-limited accel/brake.
 *  - Overtaking: a driver stuck behind a slower leader for longer than
 *    their patience considers the lane to the LEFT first (right only if
 *    left is unavailable/unsafe), gap-checks the destination for the
 *    whole manoeuvre (relative speeds + lengths), changes gradually
 *    with indicators, passes, then returns toward their preferred lane
 *    when clear. Cooldowns + hysteresis stop oscillation and
 *    unnecessary changes; a change aborts if the destination becomes
 *    unsafe mid-manoeuvre (e.g. the player cuts in).
 *  - Lane discipline: lane speed caps rise right->left; drivers drift
 *    toward their preferred lane when the road ahead is clear, and
 *    escape left if the cap holds them well below target.
 *  - The player is an obstacle: traffic brakes rather than rear-ending
 *    a slower player, and lane-change safety margins around the player
 *    are extra generous — crashes stay the player's doing.
 *
 * Performance: following runs every frame (cheap O(n) leader scan per
 * vehicle, n <= 38); lane-change DECISIONS are staggered by distance
 * from the player (near = every frame, far = 4 Hz), since the safety
 * scan is the expensive part and distant decisions don't need 60 Hz.
 */

interface Leader {
  /** Bumper-to-bumper gap ahead (m). */
  gap: number;
  speed: number;
  isPlayer: boolean;
  vehicle: TrafficVehicle | null;
}

export class TrafficAI {
  /** Active density configuration (shared, mutated by TrafficSystem). */
  settings: DensitySettings;

  constructor(
    private readonly lanes: LaneManager,
    private readonly loopLength: number,
    settings: DensitySettings,
  ) {
    this.settings = settings;
  }

  /**
   * Desired bumper-to-bumper following gap (m) for a driver at a speed:
   * base standstill gap + time headway, scaled by driver caution and
   * the density preset (hard = smaller gaps). Lengths are already
   * accounted for in the bumper gap itself.
   */
  desiredGap(vehicle: TrafficVehicle): number {
    const headway = 0.55 + (1 - vehicle.profile.aggression) * 0.35;
    return (4.5 + vehicle.speed * headway) *
      vehicle.profile.gapFactor * this.settings.followGapMultiplier;
  }

  /** Nearest vehicle (or player) ahead whose lateral span overlaps ours. */
  private findLeader(
    vehicle: TrafficVehicle,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    atLateral = vehicle.lateral,
  ): Leader | null {
    let best: Leader | null = null;
    const consider = (
      distance: number, lateral: number, length: number, width: number,
      speed: number, isPlayer: boolean, ref: TrafficVehicle | null,
    ) => {
      if (Math.abs(lateral - atLateral) > (width + vehicle.width) / 2 + 0.55) return;
      const delta = signedDelta(distance, vehicle.distance, this.loopLength);
      if (delta <= 0) return;
      const gap = delta - (length + vehicle.length) / 2;
      if (!best || gap < best.gap) best = { gap, speed, isPlayer, vehicle: ref };
    };
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      consider(other.distance, other.lateral, other.length, other.width,
        other.speed, false, other);
    }
    consider(
      player.roadDistance, player.lateralOffset, player.length, player.width,
      Math.max(player.speedMs, 0), true, null,
    );
    return best;
  }

  /**
   * Is the target lane clear enough to move into and stay there for the
   * whole manoeuvre? Ahead/behind holes must cover closing speeds over
   * the manoeuvre duration plus dimension-aware margins (bigger around
   * the player, smaller for aggressive drivers / hard density).
   */
  laneChangeSafe(
    vehicle: TrafficVehicle,
    targetLane: number,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): boolean {
    const targetCentre = this.lanes.centreOf(targetLane);
    const manoeuvreSeconds = 4.2;
    const marginScale =
      (1.18 - vehicle.profile.aggression * 0.35) *
      (0.8 + this.settings.followGapMultiplier * 0.2);
    const clear = (
      distance: number, lateral: number, length: number, width: number,
      speed: number, margin: number,
    ) => {
      if (Math.abs(lateral - targetCentre) > (width + vehicle.width) / 2 + 0.4) return true;
      const delta = signedDelta(distance, vehicle.distance, this.loopLength);
      const base = (length + vehicle.length) / 2 + margin * marginScale;
      if (delta >= 0) {
        const closing = Math.max(0, vehicle.speed - speed) * manoeuvreSeconds;
        return delta > base + closing;
      }
      const closing = Math.max(0, speed - vehicle.speed) * manoeuvreSeconds;
      return -delta > base * 0.85 + closing;
    };
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      if (!clear(other.distance, other.lateral, other.length, other.width, other.speed, 13)) {
        return false;
      }
    }
    if (!clear(
      player.roadDistance, player.lateralOffset, player.length, player.width,
      Math.max(player.speedMs, 0), 20,
    )) return false;
    // Anti-wall: don't complete a five-abreast band. If every lane
    // would be occupied within +/-13 m after this change, stay put —
    // the player must always have a lane to aim for.
    const occupied = new Set<number>([targetLane]);
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      if (Math.abs(signedDelta(other.distance, vehicle.distance, this.loopLength)) < 13) {
        let nearestLane = 0;
        let nearestDist = Infinity;
        for (let lane = 0; lane < this.lanes.laneCount; lane++) {
          const d = Math.abs(other.lateral - this.lanes.centreOf(lane));
          if (d < nearestDist) { nearestDist = d; nearestLane = lane; }
        }
        occupied.add(nearestLane);
      }
    }
    return occupied.size < this.lanes.laneCount;
  }

  /** Would moving right now just park us behind another slow vehicle? */
  private returnBlocked(
    vehicle: TrafficVehicle,
    targetLane: number,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): boolean {
    const leader = this.findLeader(
      vehicle, vehicles, player, this.lanes.centreOf(targetLane));
    if (!leader || leader.isPlayer) return false;
    const desired = vehicle.effectiveTargetSpeed();
    return leader.speed < desired - 2.2 &&
      leader.gap < this.desiredGap(vehicle) + 28;
  }

  private beginChange(
    vehicle: TrafficVehicle,
    targetLane: number,
    kind: 'overtaking' | 'returning' | 'cruise',
    target: TrafficVehicle | null,
  ): void {
    // Aggressive drivers change lanes a touch quicker; long vehicles slower.
    const duration = (3.4 + Math.random() * 1.2 + vehicle.length * 0.06) /
      (0.85 + vehicle.profile.aggression * 0.35);
    vehicle.startLaneChange(targetLane, this.lanes, duration);
    vehicle.manoeuvre = kind;
    vehicle.overtakeTarget = target;
    vehicle.overtakeTargetActivation = target ? target.activationId : -1;
    vehicle.overtakeTimer = 0;
    vehicle.stuckTimer = 0;
    vehicle.capTimer = 0;
    // Hysteresis: no new decision for a while after any change, so
    // vehicles commit instead of weaving lane to lane.
    vehicle.laneChangeCooldown =
      (6 + Math.random() * 8) / vehicle.profile.laneChangeEagerness;
  }

  /**
   * Lane-change decision for one vehicle (called at LOD-staggered rate;
   * `dt` is the accumulated time since the last decision).
   */
  private decideLaneChange(
    vehicle: TrafficVehicle,
    leader: Leader | null,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    dt: number,
  ): void {
    if (vehicle.changingLane || vehicle.laneChangeCooldown > 0) return;
    const maxLane = vehicle.spec.wide ? 1 : this.lanes.laneCount - 1;
    const lane = vehicle.lane;
    const desired = vehicle.effectiveTargetSpeed();
    const wanted = this.desiredGap(vehicle);
    const clearAhead = leader === null || leader.gap > wanted + 30;
    const rate = this.settings.laneChangeRate *
      vehicle.profile.laneChangeEagerness;

    // --- Overtaking: stuck behind a slower leader past our patience.
    const stuckBehind =
      leader !== null && !leader.isPlayer &&
      desired > leader.speed + 2.4 - vehicle.profile.aggression * 0.8 &&
      leader.gap < wanted + 16;
    if (stuckBehind && vehicle.stuckTimer >= vehicle.profile.overtakePatience / rate) {
      // Prefer the overtaking side (left); fall back to the right only
      // when left is unavailable or unsafe.
      const options: number[] = [];
      if (lane < maxLane) options.push(lane + 1);
      if (lane > 0) options.push(lane - 1);
      for (const targetLane of options) {
        if (this.laneChangeSafe(vehicle, targetLane, vehicles, player)) {
          this.beginChange(vehicle, targetLane, 'overtaking', leader.vehicle);
          return;
        }
      }
      vehicle.laneChangeCooldown = 2.2; // blocked: follow, retry soon
      return;
    }

    // --- Cap escape: lane speed cap holding us well below target.
    const capHoldingBack =
      this.lanes.speedCapOf(lane) < desired - 2.6 && clearAhead;
    if (capHoldingBack && lane < maxLane && vehicle.capTimer > 2.5 / rate) {
      if (this.laneChangeSafe(vehicle, lane + 1, vehicles, player)) {
        this.beginChange(vehicle, lane + 1, 'cruise', null);
        return;
      }
      vehicle.laneChangeCooldown = 3;
      return;
    }

    // --- Return / drift toward the preferred lane when clear.
    // After an overtake this is the "return to your lane" behaviour;
    // the returnBlocked check stops us diving back behind the vehicle
    // we just passed (or another slow one) and oscillating.
    if (lane !== vehicle.preferredLane && clearAhead) {
      const step = lane > vehicle.preferredLane ? lane - 1 : lane + 1;
      // Returning after a completed overtake is deliberate, not a
      // random drift: decide promptly. Ordinary preferred-lane drift
      // stays leisurely so traffic doesn't constantly shuffle.
      const driftRate = vehicle.manoeuvre === 'returning' ? 0.9 : 0.12;
      if (step <= maxLane && Math.random() < dt * driftRate * rate) {
        if (
          !this.returnBlocked(vehicle, step, vehicles, player) &&
          this.laneChangeSafe(vehicle, step, vehicles, player)
        ) {
          const kind = vehicle.manoeuvre === 'overtaking' ? 'returning' : 'cruise';
          this.beginChange(vehicle, step, kind, null);
          return;
        }
      }
    }

    // --- Rare unprovoked adjacent change for variety (density-scaled).
    if (Math.random() < dt * 0.002 * rate) {
      const options = [lane - 1, lane + 1].filter((l) => l >= 0 && l <= maxLane);
      if (options.length > 0) {
        const targetLane = options[Math.floor(Math.random() * options.length)];
        if (this.laneChangeSafe(vehicle, targetLane, vehicles, player)) {
          this.beginChange(vehicle, targetLane, 'cruise', null);
        }
      }
    }
  }

  /**
   * Mid-manoeuvre safety: if another vehicle (or the player) is now
   * overlapping the destination lane right beside us, abort back to
   * the original lane. The pre-change safety check makes this rare —
   * it exists for cut-ins.
   */
  private maybeAbort(
    vehicle: TrafficVehicle,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): void {
    if (!vehicle.changingLane) return;
    const targetCentre = this.lanes.centreOf(vehicle.lane);
    // Only abort early-ish; late in the change, completing is safer.
    if (Math.abs(vehicle.lateral - targetCentre) < 0.7) return;
    const threat = (
      distance: number, lateral: number, length: number, width: number,
    ): boolean => {
      if (Math.abs(lateral - targetCentre) > (width + vehicle.width) / 2 + 0.25) {
        return false;
      }
      const delta = Math.abs(signedDelta(distance, vehicle.distance, this.loopLength));
      return delta < (length + vehicle.length) / 2 + 0.8;
    };
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      if (threat(other.distance, other.lateral, other.length, other.width)) {
        vehicle.abortLaneChange(this.lanes);
        return;
      }
    }
    if (threat(player.roadDistance, player.lateralOffset, player.length, player.width)) {
      vehicle.abortLaneChange(this.lanes);
    }
  }

  /** Track overtake completion: passed the target -> may return. */
  private updateManoeuvre(vehicle: TrafficVehicle, dt: number): void {
    if (vehicle.manoeuvre !== 'overtaking') return;
    vehicle.overtakeTimer += dt;
    const target = vehicle.overtakeTarget;
    const targetGone =
      !target || !target.active ||
      target.activationId !== vehicle.overtakeTargetActivation;
    if (targetGone || vehicle.overtakeTimer > 16) {
      vehicle.manoeuvre = 'cruise';
      vehicle.overtakeTarget = null;
      return;
    }
    const delta = signedDelta(target.distance, vehicle.distance, this.loopLength);
    const fullyPast = delta < -((target.length + vehicle.length) / 2 + 7);
    if (fullyPast && !vehicle.changingLane) {
      // Pass complete: shorten the cooldown so the return-to-preferred
      // decision happens promptly (still hysteresis-guarded).
      vehicle.manoeuvre = 'returning';
      vehicle.overtakeTarget = null;
      vehicle.laneChangeCooldown = Math.min(vehicle.laneChangeCooldown, 1.6);
    }
  }

  /** Set each active vehicle's acceleration + lane decisions. */
  update(vehicles: TrafficVehicle[], player: PlayerTrafficInfo, dt: number): void {
    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      const leader = this.findLeader(vehicle, vehicles, player);
      const desiredCruise = vehicle.effectiveTargetSpeed();
      const laneCap = this.lanes.speedCapOf(vehicle.lane);
      let desiredSpeed = Math.min(desiredCruise, laneCap);
      const wanted = this.desiredGap(vehicle);

      // Stuck / cap timers feed the overtaking decision (hysteresis).
      const stuck =
        leader !== null && !leader.isPlayer &&
        desiredCruise > leader.speed + 2 &&
        leader.gap < wanted + 16;
      vehicle.stuckTimer = stuck ? vehicle.stuckTimer + dt : 0;
      vehicle.capTimer =
        laneCap < desiredCruise - 2.6 ? vehicle.capTimer + dt : 0;

      if (leader) {
        // Follow: match leader speed, corrected by gap error. Pushier
        // drivers correct harder; everyone brakes early for the player.
        const gain = 0.2 + vehicle.profile.aggression * 0.16;
        const followSpeed = leader.speed + (leader.gap - wanted) * gain;
        desiredSpeed = Math.min(desiredSpeed, Math.max(followSpeed, 0));
        if (leader.gap < wanted * 0.5) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(leader.speed - 4, 0));
        }
      }

      // Smooth accel: proportional control clamped to profile-scaled
      // comfort limits, jerk-limited so speed changes never snap.
      const emergency = leader !== null && leader.gap < wanted * 0.5;
      const accelCap = vehicle.spec.accel * vehicle.profile.accelFactor;
      const brakeCap = vehicle.spec.brake * vehicle.profile.accelFactor *
        (emergency ? 2.1 : 1);
      const accelTarget = Math.max(
        -brakeCap,
        Math.min(accelCap, (desiredSpeed - vehicle.speed) * 0.55),
      );
      const maxJerk = (3.2 + vehicle.profile.aggression * 3.6) * dt;
      vehicle.accel += Math.max(-maxJerk, Math.min(maxJerk, accelTarget - vehicle.accel));

      this.updateManoeuvre(vehicle, dt);
      this.maybeAbort(vehicle, vehicles, player);

      // Decision LOD: near vehicles decide every frame; distant ones
      // at lower Hz with accumulated dt (rates stay correct).
      const relative = signedDelta(vehicle.distance, player.roadDistance, this.loopLength);
      const interval = relative > 320 || relative < -140 ? 0.25
        : relative > 180 ? 0.1 : 0;
      vehicle.decisionTimer += dt;
      if (vehicle.decisionTimer >= interval) {
        const decisionDt = vehicle.decisionTimer;
        vehicle.decisionTimer = 0;
        this.decideLaneChange(vehicle, leader, vehicles, player, decisionDt);
      }
    }
  }
}
