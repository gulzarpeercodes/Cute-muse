import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { RoadSpline } from './RoadSpline';
import { SeededRandom, ValueNoise2D } from '../utils/random';
import { clamp, lerp, smoothstep } from '../utils/math';
import { flatMaterial, mergePainted } from '../utils/geometry';

/**
 * Rolling green hills + faceted grey/tan mountains, matching the reference
 * images. Terrain height blends smoothly into the road height near the
 * highway, then rises into hills and finally a mountain rim far away.
 *
 * Ambient occlusion approach (Milestone 01): instead of a costly SSAO pass,
 * occlusion is baked into vertex colours — valleys and the ground beside the
 * road are darkened, high sun-facing slopes are brightened. Together with
 * soft directional shadows and blob contact shadows under trees/car this
 * gives the same grounded look at a fraction of the GPU cost, which matters
 * for phone browsers later.
 */
export interface MountainPlacement {
  x: number;
  z: number;
  /** Horizontal footprint radius incl. variant extent + jitter (m). */
  footprintRadius: number;
  /** Clearance from footprint edge to road centre line (m). */
  clearance: number;
  distant: boolean;
}

export class Terrain {
  readonly group = new THREE.Group();
  /** Every mountain placed, for road-clearance audit tests. */
  readonly mountainPlacements: MountainPlacement[] = [];
  private readonly noise = new ValueNoise2D(90210);
  private readonly colourNoise = new ValueNoise2D(5150);

  constructor(private readonly spline: RoadSpline) {
    this.group.add(this.buildGround());
    this.group.add(this.buildMountains());
  }

  /** World-space ground height. Also used to plant trees/rocks/signs. */
  heightAt(x: number, z: number): number {
    const probe = new THREE.Vector3(x, 0, z);
    const { sample, distSq } = this.spline.nearestSampleBruteForce(probe);
    const distToRoad = Math.sqrt(distSq);
    const roadY = sample.position.y;

    // Hills: fractal noise, mostly rising, with the odd shallow valley.
    const hills = (this.noise.fbm(x, z, 1 / 260, 3) - 0.32) * 85;
    const detail = (this.noise.fbm(x + 500, z - 500, 1 / 70, 2) - 0.5) * 7;
    // Rim of high ground far from the centre so the horizon is never empty.
    const distFromCentre = Math.hypot(x, z);
    const rim = smoothstep(620, 940, distFromCentre) * 130;

    // Stay glued to the road near the asphalt, blend out to hills.
    const blend = smoothstep(CONFIG.road.width / 2 + 10, 130, distToRoad);
    const natural = roadY + (hills + detail + rim) * blend;
    // Road corridor: force terrain below the asphalt/shoulder near the
    // highway. The terrain grid (~7.4 m facets) is coarser than the road
    // is wide, so without this, big grass triangles sliced across the
    // asphalt and the road looked green. The shoulder apron mesh covers
    // the seam; terrain rises back to natural height beyond it.
    const corridor = smoothstep(CONFIG.road.width / 2 + 5, CONFIG.road.width / 2 + 30, distToRoad);
    const belowRoad = roadY - 0.85;
    return belowRoad + (natural - belowRoad) * corridor;
  }

  private buildGround(): THREE.Mesh {
    const size = CONFIG.world.terrainSize;
    const segments = CONFIG.world.terrainSegments;
    let geometry: THREE.BufferGeometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.attributes.position;
    const heights = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = this.heightAt(x, z);
      heights[i] = h;
      pos.setY(i, h);
    }

    // Non-indexed so every triangle gets its own flat-shaded facet colour.
    geometry = geometry.toNonIndexed();
    geometry.computeVertexNormals();

    const gPos = geometry.attributes.position;
    const gNormal = geometry.attributes.normal;
    const colours = new Float32Array(gPos.count * 3);
    const light = new THREE.Color(PALETTE.grassLight);
    const mid = new THREE.Color(PALETTE.grass);
    const dark = new THREE.Color(PALETTE.grassDark);
    const dry = new THREE.Color(0x8a8455);   // strawy worn patches
    const dirt = new THREE.Color(0x67543a);  // exposed earth
    const moss = new THREE.Color(0x2c4a2e);  // damp valley green
    const rock = new THREE.Color(0x6f6a60);
    const peak = new THREE.Color(PALETTE.mountainPeak);
    const tmp = new THREE.Color();

    for (let i = 0; i < gPos.count; i += 3) {
      // One base colour per facet, sampled at its centre, then a gentle
      // per-vertex gradient so big facets don't read as flat plastic.
      const cx = (gPos.getX(i) + gPos.getX(i + 1) + gPos.getX(i + 2)) / 3;
      const cy = (gPos.getY(i) + gPos.getY(i + 1) + gPos.getY(i + 2)) / 3;
      const cz = (gPos.getZ(i) + gPos.getZ(i + 1) + gPos.getZ(i + 2)) / 3;
      const slope = 1 - Math.abs(gNormal.getY(i)); // 0 flat, 1 vertical
      // Multi-scale patchiness: broad meadow tones + medium worn areas +
      // fine speckle. This is what kills the uniform fluorescent lawn.
      const broad = this.colourNoise.fbm(cx, cz, 1 / 210, 2);
      const patch = this.colourNoise.fbm(cx + 900, cz - 400, 1 / 64, 3);
      const fine = this.colourNoise.fbm(cx - 600, cz + 800, 1 / 17, 2);

      tmp.copy(dark).lerp(mid, clamp(broad * 1.25 - 0.05, 0, 1));
      tmp.lerp(light, clamp(patch * 1.15 - 0.42, 0, 1) * 0.75);
      // Dry strawy areas and bare dirt where the fine noise peaks.
      tmp.lerp(dry, smoothstep(0.62, 0.85, patch) * 0.5);
      tmp.lerp(dirt, smoothstep(0.72, 0.92, fine) * smoothstep(0.35, 0.65, patch) * 0.55);
      // Damp mossy green in the valleys, pale worn grass higher up.
      tmp.lerp(moss, smoothstep(24, 0, cy) * 0.5);
      tmp.lerp(dry, smoothstep(45, 95, cy) * 0.28);
      // Steep ground exposes rock/earth instead of stretching grass.
      tmp.lerp(rock, smoothstep(0.3, 0.6, slope) * 0.88);
      tmp.lerp(dirt, smoothstep(0.18, 0.38, slope) * (1 - smoothstep(0.4, 0.65, slope)) * 0.4);
      tmp.lerp(peak, smoothstep(105, 155, cy) * 0.65);

      // Baked AO, softened so shaded facets stay natural, not black-green.
      const sunFacing = clamp(
        gNormal.getX(i) * 0.45 + gNormal.getY(i) * 0.8 + gNormal.getZ(i) * 0.3,
        0,
        1,
      );
      const ao = lerp(0.86, 1.0, sunFacing);
      for (let v = 0; v < 3; v++) {
        // Per-vertex tonal drift across the facet (height + fine noise).
        const vx = gPos.getX(i + v);
        const vz = gPos.getZ(i + v);
        const drift = 0.94 + this.colourNoise.fbm(vx, vz, 1 / 26, 2) * 0.12;
        colours[(i + v) * 3] = tmp.r * ao * drift;
        colours[(i + v) * 3 + 1] = tmp.g * ao * drift;
        colours[(i + v) * 3 + 2] = tmp.b * ao * drift;
      }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));

    const mesh = new THREE.Mesh(geometry, flatMaterial({ roughness: 1 }));
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  /**
   * Big faceted mountains flanking the highway (reference image 2).
   * Three geometry variants (single peak, twin peak, broad ridge) are
   * instanced with muted grey/tan tints; a second, paler blue-grey range
   * sits far behind them for atmospheric perspective. Colour is painted
   * per facet from height + slope: green foothills, rocky steep faces,
   * pale caps only near the summits.
   */
  private buildMountains(): THREE.Group {
    const rng = new SeededRandom(777);
    const group = new THREE.Group();
    const material = flatMaterial({ roughness: 1 });

    const variants = [0, 1, 2, 3, 4].map((v) => makeMountainGeometry(v, rng));
    // Max horizontal extent of each variant in unit space (peak offset
    // + radius + jitter). The old placement ignored this AND the scale
    // factors: a mountain "255 m from the road" could have a 300 m+
    // footprint, and on the inside of the closed loop another road
    // section passes far closer than the section it was offset from —
    // so mountains landed directly over the highway. Every placement
    // is now validated against the nearest point on the FULL spline.
    const variantExtent = [1.18, 1.12, 1.17, 1.27, 1.52];
    const count = CONFIG.world.mountainCount;
    const perVariant = variants.map((_, v) =>
      Math.floor(count / variants.length) + (v < count % variants.length ? 1 : 0));

    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const tint = new THREE.Color();

    /**
     * Road exclusion zone: guarantee `footprint + clearance` metres
     * between the mountain centre and the nearest point of ANY road
     * section. Offenders are pushed directly away from the road (and,
     * if that still cannot fit, shrunk) rather than hidden — scenery
     * richness is preserved, geometry just never intersects the road.
     * Returns the (possibly reduced) base radius actually used.
     */
    const enforceClearance = (
      pos: THREE.Vector3,
      baseRadius: number,
      extent: number,
      scaleFactor: number,
      clearance: number,
    ): number => {
      let base = baseRadius;
      for (let iter = 0; iter < 12; iter++) {
        const footprint = extent * base * scaleFactor;
        const near = this.spline.nearestRoadPointXZ(pos.x, pos.z);
        const required = footprint + clearance;
        if (near.distance >= required) return base;
        // Push away from the nearest road point by the shortfall.
        let dx = pos.x - near.x;
        let dz = pos.z - near.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.001) {
          dx = pos.x;
          dz = pos.z;
        } else {
          dx /= len;
          dz /= len;
        }
        const push = required - near.distance + 4;
        pos.x += dx * push;
        pos.z += dz * push;
        // If we have pushed a long way and still cannot fit (inside
        // the loop, where road surrounds the candidate), shrink the
        // mountain to fit the space that actually exists.
        if (iter >= 5) {
          const after = this.spline.nearestRoadPointXZ(pos.x, pos.z);
          const maxBase = (after.distance - clearance) / (extent * scaleFactor);
          if (maxBase < base) base = Math.max(42, maxBase);
        }
      }
      return base;
    };

    let placed = 0;
    variants.forEach((geometry, v) => {
      const mesh = new THREE.InstancedMesh(geometry, material, perVariant[v]);
      for (let i = 0; i < perVariant[v]; i++, placed++) {
        const distance = (placed / count) * this.spline.length + rng.range(-40, 40);
        const side = placed % 2 === 0 ? 1 : -1;
        const offset = side * rng.range(300, 460);
        this.spline.sampleAt(distance, offset, out);
        position.copy(out.position);
        let baseRadius = 70 + Math.pow(rng.next(), 1.5) * 150;
        const scaleX = rng.range(0.9, 1.3);
        const scaleZ = rng.range(0.8, 1.1);
        const scaleFactor = Math.max(scaleX, scaleZ);
        // >= 55 m between footprint edge and road centre line
        // (~46 m beyond the asphalt edge): mountains flank, never loom.
        baseRadius = enforceClearance(
          position, baseRadius, variantExtent[v], scaleFactor, 55,
        );
        // Sink the base below the lowest ground under its edge: no floating.
        let groundY = this.heightAt(position.x, position.z);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          groundY = Math.min(groundY, this.heightAt(
            position.x + Math.cos(a) * baseRadius * 0.85,
            position.z + Math.sin(a) * baseRadius * 0.85,
          ));
        }
        position.y = groundY - rng.range(30, 50);
        const height = baseRadius * rng.range(0.95, 1.8);
        scale.set(baseRadius * scaleX, height, baseRadius * scaleZ);
        euler.set(0, rng.range(0, Math.PI * 2), 0);
        quaternion.setFromEuler(euler);
        matrix.compose(position, quaternion, scale);
        mesh.setMatrixAt(i, matrix);
        tint.setHSL(rng.range(0.05, 0.1), rng.range(0.04, 0.12), rng.range(0.5, 0.68));
        mesh.setColorAt(i, tint);
        const footprint = variantExtent[v] * baseRadius * scaleFactor;
        this.mountainPlacements.push({
          x: position.x, z: position.z, footprintRadius: footprint,
          clearance: this.spline.nearestRoadPointXZ(position.x, position.z).distance - footprint,
          distant: false,
        });
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.name = `mountains-${v}`;
      group.add(mesh);
    });

    // Distant range: big, pale, blue-grey silhouettes on the horizon.
    // Same exclusion validation — the old ring (780-1020 m, footprint
    // up to ~510 m) could reach back over the road on the far side.
    const farCount = 26;
    const far = new THREE.InstancedMesh(variants[4], material, farCount);
    for (let i = 0; i < farCount; i++) {
      const angle = (i / farCount) * Math.PI * 2 + rng.range(-0.08, 0.08);
      const radius = rng.range(880, 1080);
      position.set(Math.cos(angle) * radius, -60, Math.sin(angle) * radius);
      let baseRadius = rng.range(210, 320);
      baseRadius = enforceClearance(position, baseRadius, variantExtent[4], 1.0, 70);
      scale.set(baseRadius, baseRadius * rng.range(1.0, 1.45), baseRadius * 0.9);
      euler.set(0, rng.range(0, Math.PI * 2), 0);
      quaternion.setFromEuler(euler);
      matrix.compose(position, quaternion, scale);
      far.setMatrixAt(i, matrix);
      tint.setHSL(0.58, rng.range(0.12, 0.2), rng.range(0.52, 0.64));
      far.setColorAt(i, tint);
      const footprint = variantExtent[4] * baseRadius;
      this.mountainPlacements.push({
        x: position.x, z: position.z, footprintRadius: footprint,
        clearance: this.spline.nearestRoadPointXZ(position.x, position.z).distance - footprint,
        distant: true,
      });
    }
    far.instanceMatrix.needsUpdate = true;
    if (far.instanceColor) far.instanceColor.needsUpdate = true;
    far.name = 'mountains-distant';
    group.add(far);
    return group;
  }
}

/** One mountain variant: jittered cone(s) with ridged silhouette. */
function makeMountainGeometry(variant: number, rng: SeededRandom): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addPeak = (x: number, z: number, radius: number, height: number, segs: number) => {
    const cone = new THREE.ConeGeometry(radius, height, segs, 5);
    cone.translate(0, height / 2, 0);
    // Stronger jitter low down (foothill crags), gentler at the summit.
    const pos = cone.attributes.position;
    const seen = new Map<string, [number, number, number]>();
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const key = `${px.toFixed(3)},${py.toFixed(3)},${pz.toFixed(3)}`;
      let off = seen.get(key);
      if (!off) {
        const t = py / height;
        const amt = 0.16 * (1 - t * 0.55);
        off = [rng.range(-amt, amt), rng.range(-amt, amt) * 0.5, rng.range(-amt, amt)];
        seen.set(key, off);
      }
      pos.setXYZ(i, px + off[0], py + off[1], pz + off[2]);
    }
    cone.translate(x, 0, z);
    parts.push(cone);
  };
  if (variant === 0) {
    addPeak(0, 0, 1, 1, 9);
  } else if (variant === 1) {
    addPeak(-0.32, 0.1, 0.78, 1, 8);
    addPeak(0.42, -0.15, 0.62, 0.72, 8);
  } else if (variant === 2) {
    addPeak(0, 0, 1.05, 0.88, 10);
    addPeak(0.55, 0.3, 0.55, 0.55, 7);
    addPeak(-0.6, -0.25, 0.5, 0.48, 7);
  } else if (variant === 3) {
    // Jagged triple-crest ridge.
    addPeak(-0.55, 0.15, 0.6, 0.82, 7);
    addPeak(0.05, -0.1, 0.72, 1, 8);
    addPeak(0.62, 0.2, 0.55, 0.68, 7);
    addPeak(0.1, 0.55, 0.7, 0.42, 8);
  } else {
    // Broad shouldered massif — the distant-range silhouette.
    addPeak(0, 0, 1.25, 0.72, 11);
    addPeak(-0.8, -0.3, 0.7, 0.5, 8);
    addPeak(0.85, 0.35, 0.65, 0.44, 8);
  }
  const merged = mergePainted(parts.map((g) => paintMountainColours(g)));
  return merged;
}

/** Paint one peak by height + slope before merging (unit-height space). */
function paintMountainColours(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const normal = g.attributes.normal;
  const colours = new Float32Array(pos.count * 3);
  const base = new THREE.Color(PALETTE.mountainGrey);
  const tan = new THREE.Color(PALETTE.mountainTan);
  const peak = new THREE.Color(PALETTE.mountainPeak);
  const forest = new THREE.Color(0x33522f);
  const tmp = new THREE.Color();
  const facetNoise = new ValueNoise2D(31337);
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const slope = 1 - Math.abs(normal.getY(i));
    const n = facetNoise.sample(cx * 2.4 + 10, cz * 2.4 + 10, 1);
    tmp.copy(base).lerp(tan, n * 0.55);
    // Darker crags on steep faces, greener gentle foothills.
    tmp.multiplyScalar(lerp(0.6, 0.44, smoothstep(0.25, 0.75, slope)));
    tmp.lerp(forest, smoothstep(0.34, 0.06, cy) * (1 - smoothstep(0.4, 0.7, slope)) * 0.8);
    // Pale cap only high up and not on the steepest faces.
    tmp.lerp(peak, smoothstep(0.84, 0.99, cy) * (1 - smoothstep(0.55, 0.85, slope) * 0.6) * 0.85);
    for (let v = 0; v < 3; v++) {
      colours[(i + v) * 3] = tmp.r;
      colours[(i + v) * 3 + 1] = tmp.g;
      colours[(i + v) * 3 + 2] = tmp.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}
