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

  private maybeChangeLane(
    vehicle: TrafficVehicle,
    leader: Leader | null,
    vehicles: TrafficVehicle[],
    player: PlayerTrafficInfo,
    dt: number,
  ): void {
    if (vehicle.changingLane || vehicle.spec.wide) return;
    if (vehicle.laneChangeCooldown > 0) return;
    const inSlowLane = vehicle.lane === 0;
    // Overtake: stuck behind something notably slower than our target.
    const wantsOvertake =
      inSlowLane && leader !== null && !leader.isPlayer &&
      vehicle.targetSpeed > leader.speed + 3 &&
      leader.gap < this.desiredGap(vehicle.speed) + 14;
    // Cruise back to the slow lane when the fast lane is clear ahead,
    // with a small random element so traffic doesn't move in lockstep.
    const wantsReturn =
      !inSlowLane && (leader === null || leader.gap > this.desiredGap(vehicle.speed) + 30) &&
      Math.random() < dt * 0.05;
    // Occasional unprovoked lane change for variety (rare).
    const wantsWander = Math.random() < dt * 0.008;

    if (!wantsOvertake && !wantsReturn && !wantsWander) return;
    const targetLane = inSlowLane ? 1 : 0;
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

      // Lane speed discipline: slow lane caps cruising speed, so the fast
      // lane genuinely flows faster and overtaking makes sense.
      const laneCap = vehicle.lane === 0 ? 24.5 : Infinity;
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
