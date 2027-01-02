import { CONFIG } from '../game/config';

/**
 * Lane layout derived from the same road config the asphalt/markings are
 * built from, so traffic can never disagree with the painted road.
 *
 * One merged carriageway: FIVE lanes, all travelling in the same
 * direction (No Hesi style — no opposing traffic, no central median).
 * Lateral + = left, so lane 0 is the rightmost (slow) lane and lane 4
 * the leftmost (fast) lane:
 *
 *   lateral  -9    -7.2    -3.6      0      3.6     7.2     9
 *            edge | lane 0 | lane 1 | lane 2 | lane 3 | lane 4 | edge
 *                   slow  ------------------------------>  fast
 */
export interface Lane {
  index: number;
  /** Lateral offset of the lane centre from the road centre line (+ = left). */
  centre: number;
  /** Lane width in metres. */
  width: number;
  /** Cruising-speed cap for this lane (m/s): the lane-speed gradient
   *  that makes weaving/overtaking the game. */
  speedCap: number;
}

/** Lane cruising caps, rightmost -> leftmost (m/s ≈ 77..122 km/h). */
const LANE_SPEED_CAPS = [21.5, 23.5, 26, 29, 34];

export class LaneManager {
  readonly lanes: Lane[];
  readonly laneWidth: number;
  readonly laneCount: number;

  constructor() {
    this.laneCount = CONFIG.road.laneCount;
    this.laneWidth = CONFIG.road.laneWidth;
    const half = CONFIG.road.width / 2;
    this.lanes = Array.from({ length: this.laneCount }, (_, index) => ({
      index,
      // Lane 0 centre sits half a lane in from the right edge.
      centre: -half + this.laneWidth * (index + 0.5),
      width: this.laneWidth,
      speedCap: LANE_SPEED_CAPS[index] ?? Infinity,
    }));
  }

  centreOf(laneIndex: number): number {
    return this.lanes[laneIndex].centre;
  }

  speedCapOf(laneIndex: number): number {
    return this.lanes[laneIndex].speedCap;
  }

  /** Nearest lane index for a lateral offset (player reset-to-road). */
  nearestLane(lateral: number): number {
    const half = CONFIG.road.width / 2;
    const index = Math.floor((lateral + half) / this.laneWidth);
    return Math.min(this.laneCount - 1, Math.max(0, index));
  }

  /** Widest vehicle that fits a lane with a small safety margin each side. */
  fitsInLane(vehicleWidth: number, laneIndex: number): boolean {
    return vehicleWidth <= this.lanes[laneIndex].width - 0.3;
  }

  /**
   * Clamp a lateral offset so a vehicle of the given width stays fully on
   * the asphalt (never through either guardrail).
   */
  clampLateral(lateral: number, vehicleWidth: number): number {
    const halfRoad = CONFIG.road.width / 2;
    const limit = halfRoad - vehicleWidth / 2 - 0.08;
    return Math.min(limit, Math.max(-limit, lateral));
  }
}
