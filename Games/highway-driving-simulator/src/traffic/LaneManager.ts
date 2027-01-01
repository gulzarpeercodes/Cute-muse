import { CONFIG } from '../game/config';

/**
 * Lane layout derived from the same road config the asphalt/markings are
 * built from, so traffic can never disagree with the painted road.
 *
 * The highway is 12 m wide with a double-yellow centre line and white lane
 * dashes at ±3 m: two 3 m lanes each way. The player starts at lateral
 * -1.5 facing along the spline, i.e. traffic travels on the right-hand
 * side (negative lateral) in the spline direction:
 *
 *   lateral  -6        -4.5        -3        -1.5         0
 *            edge |  SLOW lane  | dash |  FAST lane  | yellow centre
 *
 * Traffic uses only these two same-direction lanes (No Hesi style, no
 * oncoming traffic). The player remains free to use the full road width;
 * the existing boundary/game-over rules are unchanged.
 */
export interface Lane {
  index: number;
  /** Lateral offset of the lane centre from the road centre line (+ = left). */
  centre: number;
  /** Lane width in metres. */
  width: number;
  /** True for the overtaking lane next to the centre line. */
  fast: boolean;
}

export class LaneManager {
  readonly lanes: Lane[];
  readonly laneWidth: number;

  constructor() {
    const half = CONFIG.road.width / 2; // 6
    // Dash offset (±3) splits each direction into two equal lanes.
    this.laneWidth = CONFIG.road.laneDashOffset; // 3
    const slowCentre = -(half - this.laneWidth / 2); // -4.5, next to edge line
    const fastCentre = -(this.laneWidth / 2); // -1.5, next to centre line
    this.lanes = [
      { index: 0, centre: slowCentre, width: this.laneWidth, fast: false },
      { index: 1, centre: fastCentre, width: this.laneWidth, fast: true },
    ];
  }

  centreOf(laneIndex: number): number {
    return this.lanes[laneIndex].centre;
  }

  /** Widest vehicle that fits a lane with a small safety margin each side. */
  fitsInLane(vehicleWidth: number, laneIndex: number): boolean {
    return vehicleWidth <= this.lanes[laneIndex].width - 0.3;
  }

  /**
   * Clamp a lateral offset so a vehicle of the given width stays fully on
   * the asphalt on the traffic side (never through the guardrail, never
   * across the centre line into oncoming lanes).
   */
  clampLateral(lateral: number, vehicleWidth: number): number {
    const halfRoad = CONFIG.road.width / 2;
    const min = -halfRoad + vehicleWidth / 2 + 0.08;
    const max = -vehicleWidth / 2 - 0.08;
    return Math.min(max, Math.max(min, lateral));
  }
}
