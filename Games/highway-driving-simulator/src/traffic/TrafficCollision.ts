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

export function obbOverlap(a: Obb, b: Obb): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const axes: [number, number][] = [
    [a.fx, a.fz], [a.lx, a.lz], [b.fx, b.fz], [b.lx, b.lz],
  ];
  for (const [ax, az] of axes) {
    const distance = Math.abs(dx * ax + dz * az);
    if (distance > projectedRadius(a, ax, az) + projectedRadius(b, ax, az)) {
      return false; // separating axis found
    }
  }
  return true;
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
  const playerObb = makeObb(
    playerWorld.x, playerWorld.z, playerWorld.yaw, player.length, player.width,
  );
  for (const vehicle of vehicles) {
    if (!vehicle.active) continue;
    // Cheap arc-length reject before the OBB test.
    const relative = Math.abs(signedDelta(vehicle.distance, player.roadDistance, loopLength));
    if (relative > (vehicle.length + player.length) / 2 + 4) continue;
    const trafficObb = makeObb(
      vehicle.worldPosition.x, vehicle.worldPosition.z, vehicle.worldYaw,
      vehicle.length, vehicle.width,
    );
    if (obbOverlap(playerObb, trafficObb)) return vehicle;
  }
  return null;
}
