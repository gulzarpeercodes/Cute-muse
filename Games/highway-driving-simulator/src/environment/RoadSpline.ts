import * as THREE from 'three';
import { CONFIG } from '../game/config';

export interface RoadSample {
  position: THREE.Vector3;
  /** Unit direction of travel along the road. */
  tangent: THREE.Vector3;
  /** Unit vector pointing to the driver's left. */
  left: THREE.Vector3;
  /** Distance from the start of the loop, in metres. */
  distance: number;
  /** Heading in radians: forward = (sin(yaw), 0, cos(yaw)). */
  yaw: number;
}

/**
 * The highway centre line: a closed Catmull-Rom spline through a ring of
 * control points, so the road loops forever with smooth curves and gentle
 * elevation changes.
 *
 * This is the shared "road API" for the whole game:
 * - Highway builds the asphalt/markings/guardrails from these samples.
 * - Terrain blends its height into the road using the nearest sample.
 * - VehicleController uses it for reset-to-road and lateral offset.
 * - A future traffic system can spawn cars with sampleAt(distance, lane)
 *   and drive them along the same spline.
 */
export class RoadSpline {
  readonly samples: RoadSample[] = [];
  readonly length: number;
  private readonly curve: THREE.CatmullRomCurve3;

  constructor() {
    // Ring of control points with varying radius + gentle height changes.
    // The raw radii varied so sharply between neighbours that the
    // spline kinked to a ~70 m radius in places — a hairpin hiding in
    // a highway, impossible at speed and a cause of "random" crashes
    // on curves. Radii are blended toward the mean and smoothed so
    // the loop keeps its character but the tightest bend is ~215 m:
    // fast and flowing, lift off for the tightest curve like No Hesi.
    const rawRadii = [430, 380, 470, 520, 450, 370, 410, 500, 540, 460, 390, 440, 510, 420];
    const blended = rawRadii.map((r) => 450 + (r - 450) * 0.55);
    const radii = blended.map((r, i) =>
      (blended[(i + blended.length - 1) % blended.length] + 2 * r +
        blended[(i + 1) % blended.length]) / 4);
    const heights = [0, 4, 10, 16, 12, 5, 0, 3, 9, 15, 11, 4, 1, 0];
    const points: THREE.Vector3[] = radii.map((radius, i) => {
      const angle = (i / radii.length) * Math.PI * 2;
      return new THREE.Vector3(
        Math.cos(angle) * radius,
        heights[i],
        Math.sin(angle) * radius,
      );
    });

    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal');
    this.length = this.curve.getLength();

    const count = CONFIG.road.samples;
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const position = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const left = new THREE.Vector3().crossVectors(up, tangent).normalize();
      this.samples.push({
        position,
        tangent,
        left,
        distance: u * this.length,
        yaw: Math.atan2(tangent.x, tangent.z),
      });
    }
  }

  /** Wrap any distance into [0, length). */
  wrapDistance(distance: number): number {
    const d = distance % this.length;
    return d < 0 ? d + this.length : d;
  }

  /**
   * Interpolated sample at a distance along the road, optionally offset
   * sideways (positive = left). Writes into `out` to avoid allocations.
   */
  sampleAt(
    distance: number,
    lateralOffset: number,
    out: { position: THREE.Vector3; tangent: THREE.Vector3; left: THREE.Vector3; yaw: number },
  ): void {
    const count = this.samples.length;
    const f = (this.wrapDistance(distance) / this.length) * count;
    const i0 = Math.floor(f) % count;
    const i1 = (i0 + 1) % count;
    const t = f - Math.floor(f);
    const a = this.samples[i0];
    const b = this.samples[i1];

    out.position.lerpVectors(a.position, b.position, t);
    out.tangent.lerpVectors(a.tangent, b.tangent, t).normalize();
    out.left.lerpVectors(a.left, b.left, t).normalize();
    out.position.addScaledVector(out.left, lateralOffset);
    out.yaw = Math.atan2(out.tangent.x, out.tangent.z);
  }

  /**
   * Find the sample nearest to a world position, searching a window around
   * `hintIndex` (the car's last known sample) so it stays cheap per frame.
   * Returns the sample index; lateral offset is signed (+ = left).
   */
  nearestSample(
    position: THREE.Vector3,
    hintIndex: number,
  ): { index: number; lateralOffset: number; distance: number } {
    const count = this.samples.length;
    const windowSize = 60;
    let bestIndex = hintIndex;
    let bestDistSq = Infinity;
    for (let offset = -windowSize; offset <= windowSize; offset++) {
      const idx = ((hintIndex + offset) % count + count) % count;
      const dSq = this.samples[idx].position.distanceToSquared(position);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIndex = idx;
      }
    }
    const sample = this.samples[bestIndex];
    const toCar = new THREE.Vector3().subVectors(position, sample.position);
    const lateralOffset = toCar.dot(sample.left);
    const along = toCar.dot(sample.tangent);
    return {
      index: bestIndex,
      lateralOffset,
      distance: this.wrapDistance(sample.distance + along),
    };
  }

  /**
   * Nearest point on the FULL road centre line in the XZ plane.
   * Scenery placement validation uses this: an object offset safely
   * from one section of the closed loop can still sit on top of
   * another section where the loop curves back, so clearance must be
   * measured against every section, not the one it was scattered from.
   * Load-time only (placement), never per frame.
   */
  nearestRoadPointXZ(x: number, z: number): { distance: number; x: number; z: number } {
    let bestDistSq = Infinity;
    let bestX = 0;
    let bestZ = 0;
    // Every 2nd sample (~4 m spacing): distance error vs the true
    // polyline is centimetres at scenery clearances, and callers add
    // metres of margin on top.
    for (let i = 0; i < this.samples.length; i += 2) {
      const s = this.samples[i].position;
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = s.x;
        bestZ = s.z;
      }
    }
    return { distance: Math.sqrt(bestDistSq), x: bestX, z: bestZ };
  }

  /** Brute-force nearest sample (used once at load for terrain/placement). */
  nearestSampleBruteForce(position: THREE.Vector3): { sample: RoadSample; distSq: number } {
    let best = this.samples[0];
    let bestDistSq = Infinity;
    // Step over samples: ~7 m spacing is plenty for terrain blending.
    for (let i = 0; i < this.samples.length; i += 4) {
      const dSq = this.samples[i].position.distanceToSquared(position);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = this.samples[i];
      }
    }
    return { sample: best, distSq: bestDistSq };
  }
}
