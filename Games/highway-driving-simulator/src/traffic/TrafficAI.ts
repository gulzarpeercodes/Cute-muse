import { LaneManager } from './LaneManager';
import { PlayerTrafficInfo, TrafficVehicle, signedDelta } from './TrafficVehicle';

/**
 * Autonomous traffic behaviour: car-following with per-vehicle target
 * speeds, smooth acceleration/braking, lane keeping and occasional
 * gradual, gap-checked lane changes.
 *
 * Everything is computed in road space (arc-length distance + lateral
 * offset on the spline), so curves need no special handling and vehicles
 * can never leave the road or overlap if the following logic is respected.
 * The player is treated as an obstacle too: traffic brakes rather than
 * rear-ending a slower player, so crashes are the player's doing
 * (cutting in / brake-checking), never unavoidable.
 */

interface Leader {
  /** Bumper-to-bumper gap ahead (m). */
  gap: number;
  speed: number;
  /** True if the leader is the player. */
  isPlayer: boolean;
}

export class TrafficAI {
  constructor(
    private readonly lanes: LaneManager,
    private readonly loopLength: number,
  ) {}

  /** Desired bumper gap at a speed: base + time headway. */
  desiredGap(speed: number): number {
    return 7 + speed * 0.85;
  }

  /** Nearest vehicle (or player) ahead whose lateral span overlaps ours. */
  private findLeader(
    vehicle: TrafficVehicle,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): Leader | null {
    let best: Leader | null = null;
    const consider = (distance: number, lateral: number, length: number, width: number, speed: number, isPlayer: boolean) => {
      // Only vehicles whose bodies overlap ours laterally can be leaders.
      if (Math.abs(lateral - vehicle.lateral) > (width + vehicle.width) / 2 + 0.55) return;
      const delta = signedDelta(distance, vehicle.distance, this.loopLength);
      if (delta <= 0) return;
      const gap = delta - (length + vehicle.length) / 2;
      if (!best || gap < best.gap) best = { gap, speed, isPlayer };
    };
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      consider(other.distance, other.lateral, other.length, other.width, other.speed, false);
    }
    consider(
      player.roadDistance, player.lateralOffset, player.length, player.width,
      Math.max(player.speedMs, 0), true,
    );
    return best;
  }

  /** Is the target lane clear enough (ahead + behind, incl. player) to move into? */
  private laneChangeSafe(
    vehicle: TrafficVehicle,
    targetLane: number,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
  ): boolean {
    const targetCentre = this.lanes.centreOf(targetLane);
    // Gaps must cover the whole manoeuvre (~4 s): a fast car closing from
    // behind in the target lane needs a much bigger hole than a slow one.
    const manoeuvreSeconds = 4.2;
    const clear = (
      distance: number, lateral: number, length: number, width: number,
      speed: number, margin: number,
    ) => {
      if (Math.abs(lateral - targetCentre) > (width + vehicle.width) / 2 + 0.4) return true;
      const delta = signedDelta(distance, vehicle.distance, this.loopLength);
      const base = (length + vehicle.length) / 2 + margin;
      if (delta >= 0) {
        // Ahead of us: we may be closing on it during the change.
        const closing = Math.max(0, vehicle.speed - speed) * manoeuvreSeconds;
        return delta > base + closing;
      }
      // Behind us: it may be closing on us during the change.
      const closing = Math.max(0, speed - vehicle.speed) * manoeuvreSeconds;
      return -delta > base * 0.85 + closing;
    };
    for (const other of vehicles) {
      if (other === vehicle || !other.active) continue;
      if (!clear(other.distance, other.lateral, other.length, other.width, other.speed, 15)) return false;
    }
    return clear(
      player.roadDistance, player.lateralOffset, player.length, player.width,
      Math.max(player.speedMs, 0), 22,
    );
  }

  /**
   * Lane discipline on the five-lane carriageway (lane 0 = rightmost/
   * slow, lane 4 = leftmost/fast):
   *  - overtake one lane LEFT when stuck behind a slower leader, or when
   *    this lane's speed cap is holding the vehicle well below target;
   *  - drift one lane RIGHT when the road ahead is clear and the lane to
   *    the right can still accommodate the vehicle's target speed;
   *  - rare unprovoked adjacent change for variety.
   * Buses/trucks (wide) only ever use the two rightmost lanes.
   * Changes are always to an adjacent lane and gap-checked for the
   * whole manoeuvre.
   */
  private maybeChangeLane(
    vehicle: TrafficVehicle,
    leader: Leader | null,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    dt: number,
  ): void {
    if (vehicle.changingLane) return;
    if (vehicle.laneChangeCooldown > 0) return;
    const maxLane = vehicle.spec.wide ? 1 : this.lanes.laneCount - 1;
    const lane = vehicle.lane;
    const clearAhead =
      leader === null || leader.gap > this.desiredGap(vehicle.speed) + 30;

    const stuckBehind =
      leader !== null && !leader.isPlayer &&
      vehicle.targetSpeed > leader.speed + 3 &&
      leader.gap < this.desiredGap(vehicle.speed) + 14;
    const capHoldingBack =
      this.lanes.speedCapOf(lane) < vehicle.targetSpeed - 1.5 && clearAhead;
    const wantsLeft = lane < maxLane && (stuckBehind || capHoldingBack);

    const rightCapOk =
      lane > 0 && vehicle.targetSpeed <= this.lanes.speedCapOf(lane - 1) + 1;
    const wantsRight =
      lane > 0 && rightCapOk && clearAhead && Math.random() < dt * 0.04;

    const wantsWander = Math.random() < dt * 0.006;

    let targetLane: number | null = null;
    if (wantsLeft) targetLane = lane + 1;
    else if (wantsRight) targetLane = lane - 1;
    else if (wantsWander) {
      const options = [lane - 1, lane + 1].filter((l) => l >= 0 && l <= maxLane);
      if (options.length > 0) {
        targetLane = options[Math.floor(Math.random() * options.length)];
      }
    }
    if (targetLane === null) return;
    if (!this.laneChangeSafe(vehicle, targetLane, vehicles, player)) {
      vehicle.laneChangeCooldown = 2.5; // try again soon, don't spam checks
      return;
    }
    vehicle.startLaneChange(targetLane, this.lanes, 3.2 + Math.random() * 1.3);
    vehicle.laneChangeCooldown = 7 + Math.random() * 9;
  }

  /** Set each active vehicle's acceleration for this step. */
  update(vehicles: TrafficVehicle[], player: PlayerTrafficInfo, dt: number): void {
    for (const vehicle of vehicles) {
      if (!vehicle.active) continue;
      const leader = this.findLeader(vehicle, vehicles, player);

      // Lane speed discipline: each lane caps cruising speed (right
      // slow, left fast), so flow genuinely speeds up to the left and
      // weaving between lanes is how the player makes progress.
      const laneCap = this.lanes.speedCapOf(vehicle.lane);
      let desiredSpeed = Math.min(vehicle.targetSpeed, laneCap);

      if (leader) {
        const wanted = this.desiredGap(vehicle.speed);
        // Follow: match leader speed, corrected by gap error.
        const followSpeed = leader.speed + (leader.gap - wanted) * 0.28;
        desiredSpeed = Math.min(desiredSpeed, Math.max(followSpeed, 0));
        // Emergency: gap collapsing — brake hard regardless of comfort.
        if (leader.gap < wanted * 0.45) {
          desiredSpeed = Math.min(desiredSpeed, Math.max(leader.speed - 4, 0));
        }
      }

      // Smooth accel: proportional control clamped to type comfort limits,
      // with jerk limiting so speed changes never snap.
      const accelTarget = Math.max(
        -vehicle.spec.brake * (leader && leader.gap < this.desiredGap(vehicle.speed) * 0.45 ? 2.1 : 1),
        Math.min(vehicle.spec.accel, (desiredSpeed - vehicle.speed) * 0.55),
      );
      const maxJerk = 6 * dt;
      vehicle.accel += Math.max(-maxJerk, Math.min(maxJerk, accelTarget - vehicle.accel));

      this.maybeChangeLane(vehicle, leader, vehicles, player, dt);
    }
  }
}
