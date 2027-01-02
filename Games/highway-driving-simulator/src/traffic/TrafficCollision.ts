import { PlayerTrafficInfo, TrafficVehicle, signedDelta } from './TrafficVehicle';

/**
 * Player-vs-traffic collision: 2D oriented bounding boxes (OBB) on the
 * road plane, tested with the separating-axis theorem. Boxes use the
 * vehicles' real dimensions shrunk slightly (forgiving near-misses,
 * no false positives when threading between lanes), and only traffic
 * within a short arc-length window is tested, so the check is O(nearby).
 */

const SHRINK_LENGTH = 0.92;
const SHRINK_WIDTH = 0.88;

interface Obb {
  x: number;
  z: number;
  /** Unit forward / left axes in XZ. Forward = (sin yaw, cos yaw). */
  fx: number;
  fz: number;
  lx: number;
  lz: number;
  halfLength: number;
  halfWidth: number;
}

function makeObb(
  x: number, z: number, yaw: number, length: number, width: number,
): Obb {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return {
    x, z, fx, fz,
    lx: fz, lz: -fx, // left = rotate forward +90° in XZ (matches spline left)
    halfLength: (length / 2) * SHRINK_LENGTH,
    halfWidth: (width / 2) * SHRINK_WIDTH,
  };
}

/** Project an OBB onto an axis, return its radius around its centre. */
function projectedRadius(obb: Obb, ax: number, az: number): number {
  return (
    Math.abs(ax * obb.fx + az * obb.fz) * obb.halfLength +
    Math.abs(ax * obb.lx + az * obb.lz) * obb.halfWidth
  );
}

export interface ObbContact {
  /** Penetration depth of the (shrunk) boxes along the impact axis. */
  overlap: number;
  /** Impact axis pointing from A toward B (unit, XZ). */
  normalX: number;
  normalZ: number;
}

/** SAT overlap with penetration depth + impact axis, or null. */
export function obbContact(a: Obb, b: Obb): ObbContact | null {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const axes: [number, number][] = [
    [a.fx, a.fz], [a.lx, a.lz], [b.fx, b.fz], [b.lx, b.lz],
  ];
  let minPenetration = Infinity;
  let normalX = 0;
  let normalZ = 0;
  for (const [ax, az] of axes) {
    const signed = dx * ax + dz * az;
    const distance = Math.abs(signed);
    const penetration =
      projectedRadius(a, ax, az) + projectedRadius(b, ax, az) - distance;
    if (penetration <= 0) return null; // separating axis found
    if (penetration < minPenetration) {
      minPenetration = penetration;
      const sign = signed >= 0 ? 1 : -1;
      normalX = ax * sign;
      normalZ = az * sign;
    }
  }
  return { overlap: minPenetration, normalX, normalZ };
}

export function obbOverlap(a: Obb, b: Obb): boolean {
  return obbContact(a, b) !== null;
}

/**
 * Collision severity classification. The old system ended the run on
 * ANY box overlap — a mirror scrape at matched speed was fatal.
 * Severity now comes from closing speed along the impact axis,
 * penetration depth and impact direction:
 *  - minor: glancing scrape (closing < ~5.5 m/s, shallow) — feedback,
 *    speed scrub, brief wobble, run continues.
 *  - moderate: firm hit (closing 5.5-11 m/s or deeper) — stronger
 *    scrub/shake, combo reset, run continues.
 *  - heavy: closing >= 11 m/s (~40 km/h), or >= 8.5 m/s with deep
 *    penetration, or very deep overlap — existing game over.
 * Rear-ending a truck at highway closing speed is heavy; threading
 * past with a scrape at similar speed is minor.
 */
export type CollisionSeverity = 'minor' | 'moderate' | 'heavy';

export interface ContactInfo {
  severity: CollisionSeverity;
  /** Closing speed along the impact axis (m/s, >= 0). */
  closingSpeed: number;
  /** Box penetration depth (m). */
  overlap: number;
  /** Impact axis in road space: +lateral = traffic is to the left. */
  normalLateral: number;
  /** +longitudinal = traffic is ahead (rear-end geometry). */
  normalLongitudinal: number;
  rearImpact: boolean;
}

export function classifyContact(
  overlap: number,
  closingSpeed: number,
  normalLateral: number,
  normalLongitudinal: number,
): ContactInfo {
  const rearImpact = normalLongitudinal > 0.55;
  let severity: CollisionSeverity = 'minor';
  if (
    closingSpeed >= 11 ||
    (closingSpeed >= 8.5 && overlap >= 0.35) ||
    (overlap >= 0.8 && closingSpeed >= 3.5) ||
    overlap >= 1.15
  ) {
    severity = 'heavy';
  } else if (
    closingSpeed >= 5.5 ||
    overlap >= 0.34 ||
    (closingSpeed >= 4 && overlap >= 0.18)
  ) {
    severity = 'moderate';
  }
  return {
    severity,
    closingSpeed,
    overlap,
    normalLateral,
    normalLongitudinal,
    rearImpact,
  };
}

/** Road-space pose for swept checks: arc-length + lateral + heading
 *  relative to the road direction (radians, + = toward left). */
export interface RoadPose {
  distance: number;
  lateral: number;
  heading: number;
  length: number;
  width: number;
}

/**
 * Swept player-vs-traffic check in road space: interpolate both poses
 * from last frame to this frame in ~1 m relative-travel substeps and
 * OBB-test each. At 195 km/h closing on a slow truck (~35 m/s) a low
 * frame rate moves the player metres per frame — a single end-of-frame
 * test could tunnel clean through a short vehicle; the swept test
 * cannot. Same forgiving shrink as the world-space test, so close
 * adjacent-lane passes still never false-positive.
 */
export function sweptRoadCollision(
  prevPlayer: RoadPose,
  player: RoadPose,
  prevVehicle: RoadPose,
  vehicle: RoadPose,
  loopLength: number,
): boolean {
  return sweptRoadContact(prevPlayer, player, prevVehicle, vehicle, loopLength) !== null;
}

/**
 * Swept contact in road space (x = lateral, z = longitudinal): the
 * deepest OBB contact along the interpolated path, or null. Normal
 * components are already in road-space axes.
 */
export function sweptRoadContact(
  prevPlayer: RoadPose,
  player: RoadPose,
  prevVehicle: RoadPose,
  vehicle: RoadPose,
  loopLength: number,
): ObbContact | null {
  // Unwrap longitudinal travel relative to the vehicle's start.
  const playerTravel = signedDelta(player.distance, prevPlayer.distance, loopLength);
  const vehicleTravel = signedDelta(vehicle.distance, prevVehicle.distance, loopLength);
  const relativeTravel = Math.abs(playerTravel - vehicleTravel);
  const lateralTravel = Math.abs(
    (player.lateral - prevPlayer.lateral) - (vehicle.lateral - prevVehicle.lateral));
  const steps = Math.min(32, Math.max(1,
    Math.ceil(Math.max(relativeTravel, lateralTravel) / 0.9)));

  const startDelta = signedDelta(prevVehicle.distance, prevPlayer.distance, loopLength);
  let deepest: ObbContact | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Coordinates: x = lateral, z = longitudinal (player at origin-ish).
    const playerObb = makeObb(
      prevPlayer.lateral + (player.lateral - prevPlayer.lateral) * t,
      playerTravel * t,
      // Heading relative to road: forward=(sin,cos) in (lateral, long.).
      prevPlayer.heading + (player.heading - prevPlayer.heading) * t,
      player.length, player.width,
    );
    const vehicleObb = makeObb(
      prevVehicle.lateral + (vehicle.lateral - prevVehicle.lateral) * t,
      startDelta + vehicleTravel * t,
      prevVehicle.heading + (vehicle.heading - prevVehicle.heading) * t,
      vehicle.length, vehicle.width,
    );
    const contact = obbContact(playerObb, vehicleObb);
    if (contact && (!deepest || contact.overlap > deepest.overlap)) {
      deepest = contact;
    }
  }
  return deepest;
}

/**
 * Returns the traffic vehicle the player is colliding with, or null.
 * `playerWorld` is the player's world position + yaw.
 */
export function checkPlayerCollision(
  player: PlayerTrafficInfo,
  playerWorld: { x: number; z: number; yaw: number },
  vehicles: TrafficVehicle[],
  loopLength: number,
): TrafficVehicle | null {
  return checkPlayerContact(player, playerWorld, vehicles, loopLength)?.vehicle ?? null;
}

/**
 * Deepest current player-vs-traffic contact, with the impact axis
 * converted to road space (lateral/longitudinal) using the player's
 * heading relative to the road.
 */
export function checkPlayerContact(
  player: PlayerTrafficInfo,
  playerWorld: { x: number; z: number; yaw: number },
  vehicles: TrafficVehicle[],
  loopLength: number,
): { vehicle: TrafficVehicle; contact: ObbContact } | null {
  const playerObb = makeObb(
    playerWorld.x, playerWorld.z, playerWorld.yaw, player.length, player.width,
  );
  let best: { vehicle: TrafficVehicle; contact: ObbContact } | null = null;
  for (const vehicle of vehicles) {
    if (!vehicle.active) continue;
    const relative = Math.abs(signedDelta(vehicle.distance, player.roadDistance, loopLength));
    if (relative > (vehicle.length + player.length) / 2 + 4) continue;
    const trafficObb = makeObb(
      vehicle.worldPosition.x, vehicle.worldPosition.z, vehicle.worldYaw,
      vehicle.length, vehicle.width,
    );
    const contact = obbContact(playerObb, trafficObb);
    if (contact && (!best || contact.overlap > best.contact.overlap)) {
      best = { vehicle, contact };
    }
  }
  return best;
}
