import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Paint every vertex of a geometry one flat colour (stored as vertex
 * colours). Merging several painted parts gives one geometry that can be
 * drawn — and instanced — with a single material/draw call.
 */
export function paintGeometry(
  geometry: THREE.BufferGeometry,
  colour: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const c = new THREE.Color(colour);
  const count = geometry.attributes.position.count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colours[i * 3] = c.r;
    colours[i * 3 + 1] = c.g;
    colours[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

/** Merge painted parts into a single flat-shaded geometry. */
export function mergePainted(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(prepared, false);
  if (!merged) throw new Error('mergeGeometries failed');
  merged.computeVertexNormals();
  return merged;
}

/** Material used by almost everything in the stylised low-poly world. */
export function flatMaterial(options: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
    metalness: 0,
    ...options,
  });
}

/**
 * Build a ribbon mesh following a series of centre points.
 * `offsets` are lateral positions across the ribbon (one vertex column each),
 * `heightAt` gives the Y lift for a column (e.g. guardrail bands).
 */
export function buildRibbon(
  centres: { position: THREE.Vector3; left: THREE.Vector3 }[],
  offsets: number[],
  yLift: number | ((column: number) => number),
  closed = true,
): THREE.BufferGeometry {
  const rows = centres.length;
  const cols = offsets.length;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const { position, left } = centres[r];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const lift = typeof yLift === 'function' ? yLift(c) : yLift;
      positions[i * 3] = position.x + left.x * offsets[c];
      positions[i * 3 + 1] = position.y + lift;
      positions[i * 3 + 2] = position.z + left.z * offsets[c];
      uvs[i * 2] = c / (cols - 1);
      uvs[i * 2 + 1] = r * 0.12; // ~18 m texture repeat along the road
    }
  }

  const rowCount = closed ? rows : rows - 1;
  for (let r = 0; r < rowCount; r++) {
    const rNext = (r + 1) % rows;
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = rNext * cols + c;
      const e = rNext * cols + c + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Jitter the vertices of a geometry for a hand-made faceted look. */
export function jitterVertices(
  geometry: THREE.BufferGeometry,
  amount: number,
  rng: { range(min: number, max: number): number },
  keepBaseY?: number,
): THREE.BufferGeometry {
  const pos = geometry.attributes.position;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let offset = seen.get(key);
    if (!offset) {
      const baseScale = keepBaseY !== undefined && y <= keepBaseY ? 0.15 : 1;
      offset = [
        rng.range(-amount, amount) * baseScale,
        rng.range(-amount, amount) * 0.6 * baseScale,
        rng.range(-amount, amount) * baseScale,
      ];
      seen.set(key, offset);
    }
    pos.setXYZ(i, x + offset[0], y + offset[1], z + offset[2]);
  }
  geometry.computeVertexNormals();
  return geometry;
}
