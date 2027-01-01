import * as THREE from 'three';
import { CONFIG, PALETTE } from '../game/config';
import { RoadSpline } from './RoadSpline';
import { SeededRandom, ValueNoise2D } from '../utils/random';
import { clamp, lerp, smoothstep } from '../utils/math';
import { flatMaterial, jitterVertices } from '../utils/geometry';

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
export class Terrain {
  readonly group = new THREE.Group();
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
    const blend = smoothstep(16, 130, distToRoad);
    const natural = roadY + (hills + detail + rim) * blend;
    // Road corridor: force terrain below the asphalt/shoulder near the
    // highway. The terrain grid (~7.4 m facets) is coarser than the road
    // is wide, so without this, big grass triangles sliced across the
    // asphalt and the road looked green. The shoulder apron mesh covers
    // the seam; terrain rises back to natural height beyond it.
    const corridor = smoothstep(9.5, 26, distToRoad);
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
    const dry = new THREE.Color(0x8fae52);
    const rock = new THREE.Color(PALETTE.mountainTan);
    const tmp = new THREE.Color();

    for (let i = 0; i < gPos.count; i += 3) {
      // One colour per facet, sampled at its centre.
      const cx = (gPos.getX(i) + gPos.getX(i + 1) + gPos.getX(i + 2)) / 3;
      const cy = (gPos.getY(i) + gPos.getY(i + 1) + gPos.getY(i + 2)) / 3;
      const cz = (gPos.getZ(i) + gPos.getZ(i + 1) + gPos.getZ(i + 2)) / 3;
      const slope = 1 - Math.abs(gNormal.getY(i)); // 0 flat, 1 vertical
      const patch = this.colourNoise.fbm(cx, cz, 1 / 90, 2);

      tmp.copy(mid).lerp(light, clamp(patch * 1.2 - 0.1, 0, 1));
      if (patch > 0.74) tmp.lerp(dry, 0.35);
      tmp.lerp(dark, smoothstep(26, 2, cy) * 0.35); // valley AO darkening
      tmp.lerp(rock, smoothstep(0.32, 0.62, slope) * 0.85); // steep = rocky
      tmp.lerp(new THREE.Color(PALETTE.mountainPeak), smoothstep(95, 150, cy) * 0.7);

      // Baked AO: darken facets facing away from the sun a touch more.
      const sunFacing = clamp(
        gNormal.getX(i) * 0.45 + gNormal.getY(i) * 0.8 + gNormal.getZ(i) * 0.3,
        0,
        1,
      );
      const ao = lerp(0.86, 1.02, sunFacing);
      for (let v = 0; v < 3; v++) {
        colours[(i + v) * 3] = tmp.r * ao;
        colours[(i + v) * 3 + 1] = tmp.g * ao;
        colours[(i + v) * 3 + 2] = tmp.b * ao;
      }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));

    const mesh = new THREE.Mesh(geometry, flatMaterial({ roughness: 1 }));
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }

  /**
   * Big faceted mountains flanking the highway (reference image 2):
   * one jittered cone geometry, instanced with grey/tan tint variation and
   * pale peaks baked into the vertex colours.
   */
  private buildMountains(): THREE.InstancedMesh {
    const rng = new SeededRandom(777);
    const cone = new THREE.ConeGeometry(1, 1, 7, 4);
    cone.translate(0, 0.5, 0);
    jitterVertices(cone, 0.14, rng, 0.02);

    const geometry = cone.index ? cone.toNonIndexed() : cone;
    geometry.computeVertexNormals();
    paintMountainColours(geometry);

    const material = flatMaterial({ roughness: 1 });
    const count = CONFIG.world.mountainCount;
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const tint = new THREE.Color();

    const out = {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      left: new THREE.Vector3(),
      yaw: 0,
    };
    for (let i = 0; i < count; i++) {
      // Flank the highway: place each mountain a safe distance from the
      // road spline so bases never overlap the asphalt or loom over it.
      const distance = (i / count) * this.spline.length + rng.range(-40, 40);
      const side = i % 2 === 0 ? 1 : -1;
      const offset = side * rng.range(250, 410);
      this.spline.sampleAt(distance, offset, out);
      position.copy(out.position);
      // Sink the base well below the local terrain so the cone never
      // floats: sample the ground under the base edge, not just centre.
      const baseRadius0 = rng.range(95, 175);
      let groundY = this.heightAt(position.x, position.z);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        groundY = Math.min(
          groundY,
          this.heightAt(
            position.x + Math.cos(a) * baseRadius0 * 0.8,
            position.z + Math.sin(a) * baseRadius0 * 0.8,
          ),
        );
      }
      position.y = groundY - rng.range(26, 44);
      const baseRadius = baseRadius0;
      const height = baseRadius * rng.range(1.15, 1.7);
      scale.set(baseRadius * rng.range(0.85, 1.25), height, baseRadius * rng.range(0.75, 1.05));
      euler.set(0, rng.range(0, Math.PI * 2), 0);
      quaternion.setFromEuler(euler);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
      tint.setHSL(0.08, rng.range(0.03, 0.12), rng.range(0.82, 0.97));
      mesh.setColorAt(i, tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.name = 'mountains';
    return mesh;
  }
}

function paintMountainColours(geometry: THREE.BufferGeometry): void {
  const pos = geometry.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const base = new THREE.Color(PALETTE.mountainGrey);
  const tan = new THREE.Color(PALETTE.mountainTan);
  const peak = new THREE.Color(PALETTE.mountainPeak);
  const tmp = new THREE.Color();
  const facetNoise = new ValueNoise2D(31337);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const n = facetNoise.sample(pos.getX(i) * 3 + 10, pos.getZ(i) * 3 + 10, 1);
    tmp.copy(base).lerp(tan, n * 0.8);
    // Green foothills where the mountain meets the meadows.
    tmp.lerp(new THREE.Color(0x4c7a44), smoothstep(0.3, 0.05, y) * 0.75);
    tmp.lerp(peak, smoothstep(0.62, 0.92, y));
    colours[i * 3] = tmp.r;
    colours[i * 3 + 1] = tmp.g;
    colours[i * 3 + 2] = tmp.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
}
